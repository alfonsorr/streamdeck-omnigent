import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { LoginError, refresh as refreshSession, type Session } from "./oauth";
import { sessions, type SessionStore } from "./sessions";
import type { GlobalSettings, ServerKind } from "./types";
import { t } from "./i18n";

const exec = promisify(execFile);

/** No hay sesión válida, o el servidor rechazó las credenciales. */
export class AuthError extends Error {
	/** @param short Texto corto (≤ 2 líneas de ~18 caracteres) para mostrar en la tecla. */
	constructor(
		message: string,
		readonly short?: string,
		/** El plugin puede arreglarlo él mismo con su login (solo Databricks): la tecla ofrece iniciar sesión al pulsarla. */
		readonly canLogin = false,
	) {
		super(message);
	}
}

/** Cómo llegar a un servidor y cómo identificarse en él. */
export interface Access {
	readonly kind: ServerKind;
	/** Texto corto para logs y mensajes (nunca contiene secretos). */
	readonly label: string;
	/** URL base de la API REST (sin barra final); las rutas son /v1/... */
	apiBase(): Promise<string>;
	/** URL base de la interfaz web / app, para construir enlaces a sesiones. */
	appBase(): Promise<string>;
	headers(): Promise<Record<string, string>>;
	/** El servidor rechazó las credenciales: descarta lo que haya en caché. */
	invalidate(): void;
	/** Las credenciales de este servidor se pueden renovar con el login propio del plugin (OAuth de Databricks). */
	readonly canSignIn?: boolean;
}

const trim = (u: string) => u.trim().replace(/\/+$/, "");
const EXTRA_PATH = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin"];

/** Normaliza la URL de un workspace: añade https:// si falta y quita barras finales. */
export function normalizeHost(url: string): string {
	const u = url.trim();
	return trim(/^https?:\/\//i.test(u) ? u : `https://${u}`);
}

export interface DatabricksOptions {
	/** Perfil de ~/.databrickscfg: da el host y, como alternativa, un token vía CLI. */
	profile?: string;
	/** URL del workspace; tiene prioridad sobre el host del perfil. */
	workspaceUrl?: string;
	cliPath?: string;
}

/** Host del workspace según los ajustes (URL explícita o host del perfil), sin ejecutar el CLI. */
export async function resolveWorkspace(o: DatabricksOptions): Promise<string | undefined> {
	if (o.workspaceUrl?.trim()) return normalizeHost(o.workspaceUrl);
	if (o.profile?.trim()) {
		const p = (await listProfiles()).find((x) => x.name === o.profile!.trim());
		return p?.host;
	}
	return undefined;
}

/**
 * Databricks. La API vive en <workspace>/api/2.0/omnigent. Token, por orden:
 * 1. la sesión propia del plugin (login con el navegador, guardada en el llavero y renovada sola);
 * 2. si hay perfil, el token OAuth que da el CLI de Databricks.
 */
export class DatabricksAccess implements Access {
	readonly kind = "databricks" as const;
	readonly canSignIn = true;
	#cli?: { value: string; expires: number };
	#own?: Session;
	#refreshing?: Promise<Session | undefined>;

	constructor(
		private readonly opts: DatabricksOptions,
		private readonly store: SessionStore = sessions,
	) {}

	get label() {
		return this.opts.workspaceUrl?.trim() ? new URL(normalizeHost(this.opts.workspaceUrl)).host : `Databricks (${this.opts.profile})`;
	}

	async #workspace(): Promise<string> {
		const host = await resolveWorkspace(this.opts);
		if (!host) throw new AuthError(this.opts.profile ? t("Profile '{profile}' not found in ~/.databrickscfg", { profile: this.opts.profile }) : t("Workspace missing"), t("Check the settings"));
		return host;
	}

	async apiBase() {
		return `${await this.#workspace()}/api/2.0/omnigent`;
	}

	/** Los enlaces omnigent:// de Databricks se construyen con el host del workspace. */
	appBase() {
		return this.#workspace();
	}

	/** Token de la sesión propia; undefined si no hay o ya no se puede renovar. */
	async #ownToken(host: string): Promise<string | undefined> {
		const valid = (s?: Session) => (s && s.expiresAt - 60_000 > Date.now() ? s.accessToken : undefined);
		const cached = valid(this.#own);
		if (cached) return cached;
		this.#refreshing ??= (async () => {
			try {
				const stored = await this.store.get(host).catch(() => undefined);
				if (!stored) return undefined;
				if (valid(stored)) return (this.#own = stored);
				if (!stored.refreshToken) return void (await this.store.delete(host));
				try {
					const renewed = await refreshSession(host, stored.refreshToken);
					await this.store.set(host, renewed);
					return (this.#own = renewed);
				} catch (e) {
					// El refresh token ya no vale: se descarta y se cae al CLI (o se pide login).
					if (e instanceof LoginError && e.code === "invalid_grant") return void (await this.store.delete(host));
					throw e;
				}
			} finally {
				this.#refreshing = undefined;
			}
		})();
		return (await this.#refreshing)?.accessToken;
	}

	async #cliToken(): Promise<string> {
		if (!this.#cli || Date.now() > this.#cli.expires) {
			const out = await runDatabricksCli(["auth", "token", "--profile", this.opts.profile!, "-o", "json"], this.opts.cliPath, this.opts.profile!);
			const t = JSON.parse(out) as { access_token: string; expiry?: string };
			const expiry = t.expiry ? Date.parse(t.expiry) : Date.now() + 15 * 60_000;
			this.#cli = { value: t.access_token, expires: expiry - 60_000 };
		}
		return this.#cli.value;
	}

	async headers() {
		const host = await this.#workspace();
		let token: string | undefined;
		try {
			token = await this.#ownToken(host);
		} catch (e) {
			if (!this.opts.profile) throw e;
		}
		if (token) return { Authorization: `Bearer ${token}` };
		if (this.opts.profile) return { Authorization: `Bearer ${await this.#cliToken()}` };
		throw new AuthError(t("No session for this workspace. Press «Sign in» in the settings"), t("No session: settings"), true);
	}

	invalidate() {
		this.#cli = undefined;
		this.#own = undefined;
	}
}

/** Ejecuta el CLI de Databricks (solo para el token de respaldo por perfil). */
async function runDatabricksCli(args: string[], cliPath: string | undefined, profile: string): Promise<string> {
	const env = { ...process.env, PATH: [process.env.PATH, ...EXTRA_PATH].filter(Boolean).join(":") };
	const candidates = [cliPath, "databricks", ...EXTRA_PATH.map((p) => `${p}/databricks`)].filter(Boolean) as string[];
	let last: any;
	for (const bin of candidates) {
		try {
			return (await exec(bin, args, { env, timeout: 30_000 })).stdout;
		} catch (e: any) {
			last = e;
			if (e?.code !== "ENOENT") break;
		}
	}
	const stderr = String(last?.stderr ?? last?.message ?? last).trim();
	if (last?.code === "ENOENT") throw new AuthError(t("No own session and the Databricks CLI was not found. Press «Sign in» in the settings"), t("No session: settings"), true);
	// Refresh token caducado o perfil sin login: el CLI lo explica en varias líneas y la primera no dice qué hacer.
	if (/refresh token|auth login|invalid_grant|not logged|cannot configure default credentials/i.test(stderr)) {
		throw new AuthError(t("No session in profile '{profile}'. Press «Sign in» in the settings or run: databricks auth login --profile {profile}", { profile }), t("No session: sign in"), true);
	}
	throw new AuthError(stderr.split("\n")[0] || t("Could not run the Databricks CLI"), t("CLI error"));
}

/** Servidor con cuentas o SSO: usa el JWT que guarda `omni login <url>` en ~/.omnigent/auth_tokens.json. */
export class StoredSessionAccess implements Access {
	readonly kind = "omnigent" as const;
	readonly #url: string;

	constructor(
		url: string,
		private readonly file = path.join(process.env.OMNIGENT_DATA_DIR || path.join(homedir(), ".omnigent"), "auth_tokens.json"),
	) {
		this.#url = trim(url);
	}

	get label() {
		return this.#url;
	}

	async apiBase() {
		return this.#url;
	}

	async appBase() {
		return this.#url;
	}

	async headers() {
		let entry: any;
		try {
			entry = JSON.parse(await readFile(this.file, "utf8"))[this.#url];
		} catch {
			entry = undefined;
		}
		const login = t("Run: omni login {url}", { url: this.#url });
		if (!entry) throw new AuthError(`${t("No saved session.")} ${login}`, t("No session: omni login"));
		if (entry.auth_type === "databricks") throw new AuthError(t("This server is Databricks: pick the «Databricks» type"), t("Type: Databricks"));
		if (typeof entry.token !== "string") throw new AuthError(`${t("Invalid session.")} ${login}`, t("Invalid session"));
		if (typeof entry.expires_at === "number" && entry.expires_at < Date.now() / 1000) throw new AuthError(`${t("Session expired.")} ${login}`, t("Session expired: omni login"));
		return { Authorization: `Bearer ${entry.token}` };
	}

	invalidate() {}
}

/** Servidor local o detrás de un proxy de identidad: sin token. Opcionalmente fija X-Forwarded-Email. */
export class ProxyAccess implements Access {
	readonly kind = "proxy" as const;
	readonly #url: string;

	constructor(
		url: string,
		private readonly email?: string,
	) {
		this.#url = trim(url);
	}

	get label() {
		return this.#url;
	}

	async apiBase() {
		return this.#url;
	}

	async appBase() {
		return this.#url;
	}

	async headers(): Promise<Record<string, string>> {
		return this.email ? { "X-Forwarded-Email": this.email } : {};
	}

	invalidate() {}
}

/** Datos que identifican un acceso: si cambian, hay que recrearlo. */
export function accessKey(s: GlobalSettings): string {
	return JSON.stringify([kindOf(s), s.profile?.trim(), s.workspaceUrl?.trim(), s.serverUrl?.trim(), s.userEmail?.trim(), s.cliPath]);
}

export function kindOf(s: GlobalSettings): ServerKind {
	return s.serverKind ?? "databricks";
}

/** Crea el acceso según los ajustes, o undefined si faltan datos. */
export function createAccess(s: GlobalSettings): Access | undefined {
	const url = s.serverUrl?.trim();
	switch (kindOf(s)) {
		case "databricks":
			return s.profile?.trim() || s.workspaceUrl?.trim() ? new DatabricksAccess({ profile: s.profile?.trim() || undefined, workspaceUrl: s.workspaceUrl?.trim() || undefined, cliPath: s.cliPath }) : undefined;
		case "omnigent":
			return url ? new StoredSessionAccess(url) : undefined;
		case "proxy":
			return url ? new ProxyAccess(url, s.userEmail?.trim() || undefined) : undefined;
	}
}

export function unconfiguredMessage(s: GlobalSettings): string {
	return kindOf(s) === "databricks" ? t("Pick a profile or the workspace URL") : t("Server URL missing");
}

/**
 * Enlace que abre una sesión en la app de escritorio (omnigent://host/c/id). Si el servidor no se puede
 * representar así (con ruta base, o http en un host que no es local), cae a la URL web.
 */
export function appLink(base: string, sessionId?: string): string {
	const u = new URL(base);
	const loopback = ["localhost", "127.0.0.1", "::1", "[::1]"].includes(u.hostname);
	const plain = (u.pathname === "/" || u.pathname === "") && !u.search && !u.hash;
	const representable = plain && (u.protocol === "https:" || (u.protocol === "http:" && loopback));
	const tail = sessionId ? `c/${encodeURIComponent(sessionId)}` : "";
	return representable ? `omnigent://${u.host}/${tail}` : `${trim(base)}/${tail}`;
}

export interface DatabricksProfile {
	name: string;
	host: string;
}

/** Extrae los perfiles con host de un fichero estilo ~/.databrickscfg (ignora la sección interna __settings__). */
export function parseProfiles(text: string): DatabricksProfile[] {
	const out: DatabricksProfile[] = [];
	let current: DatabricksProfile | undefined;
	for (const raw of text.split(/\r?\n/)) {
		const line = raw.trim();
		const section = /^\[(.+)\]$/.exec(line);
		if (section) {
			current = section[1] === "__settings__" ? undefined : { name: section[1], host: "" };
			if (current) out.push(current);
			continue;
		}
		const kv = /^host\s*=\s*(.+)$/i.exec(line);
		if (kv && current) current.host = kv[1].trim().replace(/\/+$/, "");
	}
	return out.filter((p) => p.host);
}

/**
 * Perfiles de Databricks disponibles. Se lee el fichero directamente: `databricks auth profiles` puede tardar
 * minutos porque consulta cada host, incluso con --skip-validate.
 */
export async function listProfiles(file = process.env.DATABRICKS_CONFIG_FILE || path.join(homedir(), ".databrickscfg")): Promise<DatabricksProfile[]> {
	try {
		return parseProfiles(await readFile(file, "utf8"));
	} catch {
		return [];
	}
}
