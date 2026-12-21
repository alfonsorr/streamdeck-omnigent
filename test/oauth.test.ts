import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, it } from "node:test";

import { AuthError, DatabricksAccess, appLink, parseProfiles } from "../src/omnigent/access";
import { LoginError, login, pkcePair, refresh } from "../src/omnigent/oauth";
import { FileStore, KeychainStore } from "../src/omnigent/sessions";

/** Workspace falso: publica la configuración OAuth y canjea códigos / refresh tokens. */
function fakeWorkspace() {
	const calls: Record<string, string>[] = [];
	let nextRefresh: "ok" | "invalid_grant" = "ok";
	const server: Server = createServer(async (req, res) => {
		const base = `http://127.0.0.1:${(server.address() as any).port}`;
		if (req.url?.startsWith("/oidc/.well-known/")) {
			res.setHeader("content-type", "application/json");
			return void res.end(JSON.stringify({ authorization_endpoint: `${base}/oidc/v1/authorize`, token_endpoint: `${base}/oidc/v1/token` }));
		}
		if (req.url === "/oidc/v1/token" && req.method === "POST") {
			let body = "";
			for await (const c of req) body += c;
			const form = Object.fromEntries(new URLSearchParams(body));
			calls.push(form);
			res.setHeader("content-type", "application/json");
			if (form.grant_type === "refresh_token" && nextRefresh === "invalid_grant") {
				res.statusCode = 400;
				return void res.end(JSON.stringify({ error: "invalid_grant", error_description: "refresh token revoked" }));
			}
			return void res.end(JSON.stringify({ access_token: `AT-${calls.length}`, refresh_token: `RT-${calls.length}`, expires_in: 3600 }));
		}
		res.statusCode = 404;
		res.end();
	});
	return {
		server,
		calls,
		setRefresh: (v: "ok" | "invalid_grant") => (nextRefresh = v),
		listen: () => new Promise<string>((r) => server.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${(server.address() as any).port}`))),
	};
}

/** «Navegador» falso: lee la URL de autorización y llama a la redirección local como lo haría Databricks. */
const browser = (mutate?: (q: URLSearchParams) => void) => async (authorizeUrl: string) => {
	const u = new URL(authorizeUrl);
	const q = new URLSearchParams({ code: "CODE-1", state: u.searchParams.get("state")! });
	mutate?.(q);
	await fetch(`${u.searchParams.get("redirect_uri")}/?${q}`);
};

describe("OAuth", () => {
	const ws = fakeWorkspace();
	let host = "";
	before(async () => (host = await ws.listen()));
	after(() => ws.server.close());

	it("PKCE: ejemplo del RFC 7636", () => {
		assert.equal(pkcePair("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk").challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
	});

	it("login: canjea el código con el verifier que corresponde al challenge enviado", async () => {
		let sent: URLSearchParams | undefined;
		const s = await login(host, {
			redirectPort: 18020,
			open: async (url) => {
				sent = new URL(url).searchParams;
				await browser()(url);
			},
		});
		assert.equal(s.accessToken.startsWith("AT-"), true);
		assert.ok(s.refreshToken && s.expiresAt > Date.now());
		const exchange = ws.calls.at(-1)!;
		assert.equal(exchange.grant_type, "authorization_code");
		assert.equal(exchange.code, "CODE-1");
		assert.equal(exchange.client_id, "databricks-cli");
		assert.equal(pkcePair(exchange.code_verifier).challenge, sent!.get("code_challenge"));
		assert.equal(sent!.get("code_challenge_method"), "S256");
		assert.match(sent!.get("scope")!, /offline_access/);
	});

	it("login: rejects a redirect with a different state", async () => {
		await assert.rejects(login(host, { redirectPort: 18021, open: browser((q) => q.set("state", "otro")) , timeoutMs: 1500 }), /Timed out/);
	});

	it("login: propaga el error que devuelve el servidor de autorización", async () => {
		await assert.rejects(login(host, { redirectPort: 18022, open: async (url) => { const u = new URL(url); await fetch(`${u.searchParams.get("redirect_uri")}/?error=access_denied&error_description=Denegado&state=${u.searchParams.get("state")}`); } }), /Denegado/);
	});

	it("login: puerto ocupado y tiempo agotado", async () => {
		const blocker = createServer().listen(18023, "127.0.0.1");
		await new Promise((r) => blocker.once("listening", r));
		try {
			await assert.rejects(login(host, { redirectPort: 18023, open: async () => {} }), /busy/);
		} finally {
			blocker.close();
		}
		await assert.rejects(login(host, { redirectPort: 18024, open: async () => {}, timeoutMs: 300 }), /Timed out/);
	});

	it("refresh: renueva y conserva el refresh token; invalid_grant se distingue", async () => {
		const s = await refresh(host, "RT-old");
		assert.ok(s.accessToken && s.refreshToken);
		ws.setRefresh("invalid_grant");
		await assert.rejects(refresh(host, "RT-old"), (e: any) => e instanceof LoginError && e.code === "invalid_grant");
		ws.setRefresh("ok");
	});
});

describe("DatabricksAccess con sesión propia", () => {
	const ws = fakeWorkspace();
	let host = "";
	let dir = "";
	before(async () => {
		host = await ws.listen();
		dir = mkdtempSync(path.join(tmpdir(), "omni-sessions-"));
	});
	after(() => {
		ws.server.close();
		rmSync(dir, { recursive: true, force: true });
	});

	it("usa el token guardado mientras sea válido", async () => {
		const store = new FileStore(path.join(dir, "a.json"));
		await store.set(host, { accessToken: "SAVED", refreshToken: "R", expiresAt: Date.now() + 3_600_000 });
		const a = new DatabricksAccess({ workspaceUrl: host }, store);
		assert.deepEqual(await a.headers(), { Authorization: "Bearer SAVED" });
		assert.equal(ws.calls.length, 0);
	});

	it("renueva si caducó y guarda la sesión renovada", async () => {
		const store = new FileStore(path.join(dir, "b.json"));
		await store.set(host, { accessToken: "OLD", refreshToken: "R1", expiresAt: Date.now() - 1000 });
		const a = new DatabricksAccess({ workspaceUrl: host }, store);
		const h = await a.headers();
		assert.match(h.Authorization, /^Bearer AT-/);
		assert.equal((await store.get(host))?.accessToken, h.Authorization.slice(7));
		assert.equal(ws.calls.at(-1)!.refresh_token, "R1");
	});

	it("si el refresh token no vale, borra la sesión y pide login (sin perfil)", async () => {
		const store = new FileStore(path.join(dir, "c.json"));
		await store.set(host, { accessToken: "OLD", refreshToken: "R1", expiresAt: Date.now() - 1000 });
		ws.setRefresh("invalid_grant");
		const a = new DatabricksAccess({ workspaceUrl: host }, store);
		await assert.rejects(a.headers(), (e: any) => e instanceof AuthError && /Sign in/.test(e.message));
		assert.equal(await store.get(host), undefined);
	});

	it("sin sesión ni perfil: pide iniciar sesión; sin workspace: avisa", async () => {
		const store = new FileStore(path.join(dir, "d.json"));
		await assert.rejects(new DatabricksAccess({ workspaceUrl: host }, store).headers(), /Sign in/);
		await assert.rejects(new DatabricksAccess({}, store).headers(), /Workspace missing/);
	});

	it("tecla: sin sesión se puede arreglar con el login propio; un perfil inexistente no", async () => {
		const store = new FileStore(path.join(dir, "e.json"));
		await assert.rejects(new DatabricksAccess({ workspaceUrl: host }, store).headers(), (e: any) => e instanceof AuthError && e.canLogin === true);
		await assert.rejects(new DatabricksAccess({}, store).headers(), (e: any) => e instanceof AuthError && e.canLogin === false);
	});
});

describe("Almacén de sesiones", () => {
	const s = { accessToken: "a", refreshToken: "r", expiresAt: 123 };
	it("FileStore: guardar, leer y borrar", async () => {
		const dir = mkdtempSync(path.join(tmpdir(), "omni-fs-"));
		const st = new FileStore(path.join(dir, "s.json"));
		await st.set("h1", s);
		assert.deepEqual(await st.get("h1"), s);
		await st.delete("h1");
		assert.equal(await st.get("h1"), undefined);
		rmSync(dir, { recursive: true, force: true });
	});
	it("Llavero de macOS: guardar, leer y borrar", { skip: process.platform !== "darwin" }, async () => {
		const st = new KeychainStore("com.alfonsorr.streamdeck-omnigent.test");
		await st.set("test.invalid", s);
		assert.deepEqual(await st.get("test.invalid"), s);
		await st.delete("test.invalid");
		assert.equal(await st.get("test.invalid"), undefined);
	});
});

describe("Utilidades", () => {
	it("parseProfiles ignora __settings__ y secciones sin host", () => {
		assert.deepEqual(parseProfiles("[a]\nhost = https://x.com/\n[__settings__]\nfoo=1\n[sin]\ntoken=1\n[b]\r\nhost=https://y.com"), [
			{ name: "a", host: "https://x.com" },
			{ name: "b", host: "https://y.com" },
		]);
	});
	it("appLink: deep link o URL web según el servidor", () => {
		assert.equal(appLink("https://d.cloud.databricks.com", "42"), "omnigent://d.cloud.databricks.com/c/42");
		assert.equal(appLink("http://127.0.0.1:6767", "1"), "omnigent://127.0.0.1:6767/c/1");
		assert.equal(appLink("http://10.0.0.5:6767", "1"), "http://10.0.0.5:6767/c/1");
		assert.equal(appLink("https://a.com/omnigent", "1"), "https://a.com/omnigent/c/1");
	});
});
