import { EventEmitter } from "node:events";

import { accessKey, createAccess, unconfiguredMessage } from "./access";
import { AuthError, OmnigentClient } from "./client";
import { levelOf, type GlobalSettings, type Project, type Level, type PendingApproval, type SessionSummary } from "./types";
import { t } from "./i18n";

export type StoreStatus = "unconfigured" | "error" | "ok";

export interface Snapshot {
	status: StoreStatus;
	message?: string;
	/** Versión corta del mensaje, para la tecla. */
	shortMessage?: string;
	/** El error se arregla iniciando sesión desde el plugin: la tecla lo ofrece al pulsarla. */
	canLogin?: boolean;
	/** Servidor al que está conectado (texto para mostrar). */
	host?: string;
	/** Sesiones activas, ordenadas por urgencia. */
	sessions: SessionSummary[];
	/** Aprobación pendiente por id de sesión. */
	approvals: Map<string, PendingApproval>;
	/** Proyectos conocidos por id (nombre e icono), para pintar el icono en cada hueco. */
	projects: Map<string, Project>;
	counts: Record<Level, number>;
}

const ORDER: Record<Level, number> = { pending: 0, failed: 1, running: 2, waiting: 3, idle: 4 };
const POLL_MS = 3_000;
const ERROR_POLL_MS = 10_000;

export interface Logger {
	info(m: string): void;
	warn(m: string): void;
	error(m: string): void;
}

/** Estado compartido: sondea Omnigent mientras haya teclas visibles y avisa con el evento "update". */
export class Store extends EventEmitter {
	#settings: GlobalSettings = {};
	#client?: OmnigentClient;
	#retained = 0;
	#timer?: NodeJS.Timeout;
	#polling = false;
	#projects = new Map<string, Project>();
	#projectsAt = 0;
	#approvalCache = new Map<string, { revision: number; approval?: PendingApproval }>();
	snapshot: Snapshot = emptySnapshot("unconfigured", "");
	#panelProject: string | undefined;
	#signingIn = false;

	/** Hay un login del navegador en curso (las teclas lo muestran en vez del error). */
	get signingIn(): boolean {
		return this.#signingIn;
	}

	set signingIn(value: boolean) {
		if (value === this.#signingIn) return;
		this.#signingIn = value;
		this.emit("update");
	}

	/** Proyecto que muestra el panel de sesiones: el de la tecla «Omnigent» que lo abrió (undefined = todos). */
	get panelProject(): string | undefined {
		return this.#panelProject;
	}

	set panelProject(id: string | undefined) {
		if ((id || undefined) === this.#panelProject) return;
		this.#panelProject = id || undefined;
		this.emit("update");
	}

	/** Vista de las sesiones limitada a un proyecto (sin id: todas). Cada tecla pide la suya, así son independientes. */
	view(projectId?: string): Snapshot {
		if (!projectId) return this.snapshot;
		const sessions = this.snapshot.sessions.filter((s) => s.projectId === projectId);
		const counts: Record<Level, number> = { pending: 0, failed: 0, running: 0, waiting: 0, idle: 0 };
		for (const s of sessions) counts[levelOf(s)]++;
		return { ...this.snapshot, sessions, counts };
	}

	constructor(private readonly log: Logger) {
		super();
	}

	get settings(): GlobalSettings {
		return this.#settings;
	}

	get client(): OmnigentClient | undefined {
		return this.#client;
	}

	configure(settings: GlobalSettings): void {
		const changed = accessKey(settings) !== accessKey(this.#settings) || !this.#client !== !createAccess(settings);
		this.#settings = settings;
		if (changed) {
			const access = createAccess(settings);
			this.#client = access ? new OmnigentClient(access) : undefined;
			this.#approvalCache.clear();
			this.#projects = new Map();
			this.#projectsAt = 0;
			this.snapshot = access ? emptySnapshot("error", t("Connecting…")) : emptySnapshot("unconfigured", unconfiguredMessage(settings));
			this.emit("update");
		}
		void this.refreshNow();
	}

	/** Una tecla visible necesita datos: arranca el sondeo si no estaba activo. */
	retain(): void {
		if (this.#retained++ === 0) void this.#loop();
	}

	release(): void {
		if (--this.#retained <= 0) {
			this.#retained = 0;
			clearTimeout(this.#timer);
			this.#timer = undefined;
		}
	}

	async refreshNow(): Promise<void> {
		if (this.#retained > 0) {
			clearTimeout(this.#timer);
			await this.#loop();
		}
	}

	async resolve(a: PendingApproval, action: "accept" | "decline"): Promise<void> {
		if (!this.#client) throw new Error(t("Plugin not configured"));
		await this.#client.resolve(a, action);
		this.#approvalCache.delete(a.sessionId);
		void this.refreshNow();
	}

	async #loop(): Promise<void> {
		if (this.#polling) return;
		this.#polling = true;
		let next = POLL_MS;
		try {
			await this.pollOnce();
		} catch (e) {
			next = ERROR_POLL_MS;
			this.#fail(e);
		} finally {
			this.#polling = false;
			if (this.#retained > 0) this.#timer = setTimeout(() => void this.#loop(), next);
		}
	}

	/** Un ciclo de sondeo (público para poder probarlo sin Stream Deck). */
	async pollOnce(): Promise<Snapshot> {
		const client = this.#client;
		if (!client) {
			this.snapshot = emptySnapshot("unconfigured", unconfiguredMessage(this.#settings));
			this.emit("update");
			return this.snapshot;
		}
		const all = await client.listSessions();
		await this.#loadProjects(client, all);
		const cutoff = Date.now() / 1000 - (this.#settings.activeMinutes ?? 60) * 60;
		const sessions = all
			.filter((s) => levelOf(s) !== "idle" || s.updatedAt >= cutoff)
			.sort((a, b) => ORDER[levelOf(a)] - ORDER[levelOf(b)] || b.updatedAt - a.updatedAt);

		const approvals = new Map<string, PendingApproval>();
		for (const s of sessions) {
			if (s.pendingCount === 0) {
				this.#approvalCache.delete(s.id);
				continue;
			}
			let c = this.#approvalCache.get(s.id);
			if (!c || c.revision !== s.pendingRevision) {
				try {
					c = { revision: s.pendingRevision, approval: await client.pendingApproval(s.id) };
					this.#approvalCache.set(s.id, c);
				} catch (e) {
					this.log.warn(`Could not read the approval of ${s.id}: ${(e as Error).message}`);
					continue;
				}
			}
			if (c.approval) approvals.set(s.id, c.approval);
		}

		const counts: Record<Level, number> = { pending: 0, failed: 0, running: 0, waiting: 0, idle: 0 };
		for (const s of sessions) counts[levelOf(s)]++;
		this.snapshot = { status: "ok", host: client.label, sessions, approvals, projects: this.#projects, counts };
		this.emit("update");
		return this.snapshot;
	}

	/** Los proyectos cambian poco: se piden como mucho una vez por minuto, o antes si aparece una sesión de un proyecto desconocido. */
	async #loadProjects(client: OmnigentClient, sessions: SessionSummary[]): Promise<void> {
		const unknown = sessions.some((s) => s.projectId && !this.#projects.has(s.projectId));
		if (!unknown && Date.now() - this.#projectsAt < 60_000) return;
		this.#projectsAt = Date.now();
		try {
			this.#projects = new Map((await client.listProjects()).map((p) => [p.id, p]));
		} catch (e) {
			this.log.warn(`Could not read the projects: ${(e as Error).message}`); // no es crítico: solo se pierde el icono
		}
	}

	#fail(e: unknown): void {
		const message = e instanceof AuthError ? e.message : t("No connection: {error}", { error: (e as Error).message });
		this.log.warn(message);
		this.snapshot = { ...emptySnapshot("error", message), shortMessage: e instanceof AuthError ? e.short : t("No connection"), canLogin: e instanceof AuthError && e.canLogin, host: this.snapshot.host };
		this.emit("update");
	}
}

function emptySnapshot(status: StoreStatus, message: string): Snapshot {
	return {
		status,
		message,
		sessions: [],
		approvals: new Map(),
		projects: new Map(),
		counts: { pending: 0, failed: 0, running: 0, waiting: 0, idle: 0 },
	};
}
