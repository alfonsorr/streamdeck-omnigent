import { AuthError, appLink, type Access } from "./access";
import type { PendingApproval, Project, SessionStatus, SessionSummary } from "./types";
import { t } from "./i18n";

export { AuthError };

/** Cliente de la API REST de Omnigent. La forma de llegar al servidor y de identificarse la aporta `Access`. */
export class OmnigentClient {
	/** `fetchImpl` solo se cambia en los tests. */
	constructor(
		readonly access: Access,
		private readonly fetchImpl: typeof fetch = fetch,
	) {}

	get label(): string {
		return this.access.label;
	}

	async #fetch(url: string, init: RequestInit): Promise<Response> {
		try {
			return await this.fetchImpl(url, init);
		} catch (e: any) {
			const why = e?.cause?.code ?? e?.name ?? "network error";
			throw new Error(t("Could not connect to {label} ({why})", { label: this.access.label, why }));
		}
	}

	async #api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
		const url = `${await this.access.apiBase()}${path}`;
		const res = await this.#fetch(url, {
			method: init.method ?? "GET",
			redirect: "manual",
			signal: AbortSignal.timeout(15_000),
			headers: {
				Accept: "application/json",
				...(await this.access.headers()),
				...(init.body !== undefined ? { "Content-Type": "application/json" } : {}),
			},
			body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
		});
		if ((res.status >= 300 && res.status < 400) || res.status === 401 || res.status === 403) {
			this.access.invalidate();
			throw new AuthError(t("The server rejected access ({status}) to {label}", { status: res.status, label: this.access.label }), t("Access rejected"), !!this.access.canSignIn);
		}
		if (!res.ok) throw new Error(`HTTP ${res.status} en ${path}: ${(await res.text()).slice(0, 160)}`);
		return (await res.json()) as T;
	}

	/** Enlace para abrir una sesión (o la home) en la app de Omnigent. */
	async appLink(sessionId?: string): Promise<string> {
		return appLink(await this.access.appBase(), sessionId);
	}

	async listSessions(limit = 50): Promise<SessionSummary[]> {
		const r = await this.#api<{ data: any[] }>(`/v1/sessions?limit=${limit}`);
		return r.data
			.filter((s) => !s.archived)
			.map((s) => ({
				id: String(s.id),
				title: (s.title as string | null) || t("(untitled)"),
				status: (s.status as SessionStatus) ?? "idle",
				blockedOn: s.blocked_on ?? null,
				pendingCount: Number(s.pending_elicitations_count ?? 0),
				pendingRevision: Number(s.pending_elicitations_revision ?? 0),
				updatedAt: Number(s.updated_at ?? 0),
				projectId: typeof s.project_id === "string" && s.project_id ? s.project_id : null,
			}));
	}

	/** Proyectos (carpetas) del usuario, con su icono. Las carpetas sin id (solo etiqueta) no se pueden filtrar y se omiten. */
	async listProjects(): Promise<Project[]> {
		const r = await this.#api<Array<{ id?: string | null; name?: string; icon?: string | null }>>("/v1/sessions/projects");
		return r.filter((p) => p.id).map((p) => ({ id: String(p.id), name: String(p.name ?? p.id), icon: p.icon || undefined }));
	}

	/** Primera aprobación pendiente de la sesión (si hay). */
	async pendingApproval(sessionId: string): Promise<PendingApproval | undefined> {
		const s = await this.#api<{ pending_elicitations?: any[] }>(`/v1/sessions/${encodeURIComponent(sessionId)}`);
		const ev = s.pending_elicitations?.[0];
		if (!ev?.elicitation_id) return undefined;
		const p = ev.params ?? {};
		return {
			sessionId,
			targetSessionId: String(p.target_session_id ?? sessionId),
			elicitationId: String(ev.elicitation_id),
			message: String(p.content_preview || p.message || t("Approval required")),
		};
	}

	/** Responde a una aprobación: accept = aprobar, decline = denegar. */
	async resolve(a: PendingApproval, action: "accept" | "decline"): Promise<void> {
		await this.#api(
			`/v1/sessions/${encodeURIComponent(a.targetSessionId)}/elicitations/${encodeURIComponent(a.elicitationId)}/resolve`,
			{ method: "POST", body: { action } },
		);
	}
}
