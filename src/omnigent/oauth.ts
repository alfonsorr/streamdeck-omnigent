import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { t } from "./i18n";

/**
 * Login OAuth de usuario (código de autorización + PKCE) contra un workspace de Databricks, sin pasar por el CLI.
 * Usa el cliente público `databricks-cli` y la redirección local que éste tiene registrada (http://localhost:8020).
 */
export const CLIENT_ID = "databricks-cli";
export const REDIRECT_PORT = 8020;
export const SCOPES = "all-apis offline_access";

export interface Session {
	accessToken: string;
	refreshToken?: string;
	/** Instante de caducidad del access token (ms desde epoch). */
	expiresAt: number;
}

export class LoginError extends Error {
	/** Código OAuth (p. ej. "invalid_grant" cuando el refresh token ya no vale). */
	constructor(
		message: string,
		readonly code?: string,
	) {
		super(message);
	}
}

const b64url = (b: Buffer) => b.toString("base64url");

export function pkcePair(verifier: string = b64url(randomBytes(32))) {
	return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

async function endpoints(host: string): Promise<{ authorize: string; token: string }> {
	const r = await fetch(`${host}/oidc/.well-known/oauth-authorization-server`, { signal: AbortSignal.timeout(15_000) }).catch((e) => {
		throw new LoginError(`No se pudo conectar con ${host} (${e?.cause?.code ?? e?.name ?? "red"})`);
	});
	if (!r.ok) throw new LoginError(t("The workspace does not publish its OAuth configuration (HTTP {status})", { status: r.status }));
	const d: any = await r.json();
	if (!d.authorization_endpoint || !d.token_endpoint) throw new LoginError(t("Incomplete OAuth configuration"));
	return { authorize: d.authorization_endpoint, token: d.token_endpoint };
}

async function tokenRequest(tokenEndpoint: string, form: Record<string, string>, previousRefresh?: string): Promise<Session> {
	const r = await fetch(tokenEndpoint, {
		method: "POST",
		headers: { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
		body: new URLSearchParams(form),
		signal: AbortSignal.timeout(15_000),
	}).catch((e) => {
		throw new LoginError(`No se pudo conectar con el servidor OAuth (${e?.cause?.code ?? e?.name ?? "red"})`);
	});
	const d: any = await r.json().catch(() => ({}));
	if (!r.ok || !d.access_token) throw new LoginError(d.error_description || d.error || `HTTP ${r.status}`, d.error);
	return {
		accessToken: d.access_token,
		refreshToken: d.refresh_token ?? previousRefresh,
		expiresAt: Date.now() + Number(d.expires_in ?? 3600) * 1000,
	};
}

const page = (title: string, body: string) =>
	`<!doctype html><meta charset="utf-8"><title>${title}</title><body style="font:16px system-ui;margin:15vh auto;max-width:28em;text-align:center"><h2>${title}</h2><p>${body}</p>`;

export interface LoginOptions {
	/** Abre la URL de autorización en el navegador. */
	open: (url: string) => Promise<void>;
	timeoutMs?: number;
	/** Solo para pruebas. */
	redirectPort?: number;
}

/** Abre el navegador, espera la redirección local con el código y lo canjea por tokens. */
export async function login(host: string, opts: LoginOptions): Promise<Session> {
	const ep = await endpoints(host);
	const { verifier, challenge } = pkcePair();
	const state = b64url(randomBytes(16));
	const port = opts.redirectPort ?? REDIRECT_PORT;
	const redirect = `http://localhost:${port}`;

	const code = await new Promise<string>((resolve, reject) => {
		let finished = false;
		const server = createServer((req, res) => {
			const q = new URL(req.url ?? "/", redirect).searchParams;
			if (!q.has("code") && !q.has("error")) return void res.writeHead(404).end(); // favicon, etc.
			const reply = (status: number, title: string, body: string) => {
				res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" }).end(page(title, body));
			};
			if (q.get("state") !== state) return reply(400, t("Invalid response"), t("State mismatch; try again from the Stream Deck."));
			if (q.has("error")) {
				const msg = q.get("error_description") || q.get("error")!;
				reply(400, t("Could not sign in"), msg);
				return finish(() => reject(new LoginError(msg, q.get("error")!)));
			}
			reply(200, t("Signed in"), t("You can close this tab and go back to the Stream Deck."));
			finish(() => resolve(q.get("code")!));
		});
		const timer = setTimeout(() => finish(() => reject(new LoginError(t("Timed out waiting for the browser login")))), opts.timeoutMs ?? 180_000);
		function finish(settle: () => void) {
			if (finished) return;
			finished = true;
			clearTimeout(timer);
			server.close();
			server.closeAllConnections();
			settle();
		}
		server.once("error", (e: NodeJS.ErrnoException) => {
			finished = true;
			clearTimeout(timer);
			reject(new LoginError(e.code === "EADDRINUSE" ? t("Port {port} is busy (is another login in progress?)", { port }) : e.message));
		});
		server.listen(port, "127.0.0.1", () => {
			const url = new URL(ep.authorize);
			url.search = new URLSearchParams({
				client_id: CLIENT_ID,
				redirect_uri: redirect,
				response_type: "code",
				scope: SCOPES,
				state,
				code_challenge: challenge,
				code_challenge_method: "S256",
			}).toString();
			opts.open(url.toString()).catch((e) => finish(() => reject(new LoginError(`No se pudo abrir el navegador: ${e?.message ?? e}`))));
		});
	});

	return tokenRequest(ep.token, { grant_type: "authorization_code", client_id: CLIENT_ID, code, redirect_uri: redirect, code_verifier: verifier });
}

/** Renueva el access token con el refresh token. Lanza LoginError con code "invalid_grant" si ya no vale. */
export async function refresh(host: string, refreshToken: string): Promise<Session> {
	const ep = await endpoints(host);
	return tokenRequest(ep.token, { grant_type: "refresh_token", client_id: CLIENT_ID, refresh_token: refreshToken }, refreshToken);
}
