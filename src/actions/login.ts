import streamDeck from "@elgato/streamdeck";

import { resolveWorkspace } from "../omnigent/access";
import { login } from "../omnigent/oauth";
import { sessions } from "../omnigent/sessions";
import { store } from "./shared";

type State = "none" | "waiting" | "ok" | "error";
let running = false;

const send = (state: State, text: string) => streamDeck.ui.sendToPropertyInspector({ event: "loginStatus", state, text });
const workspace = () => resolveWorkspace({ profile: store.settings.profile, workspaceUrl: store.settings.workspaceUrl });

async function whoAmI(host: string, token: string): Promise<string | undefined> {
	try {
		const r = await fetch(`${host}/api/2.0/preview/scim/v2/Me`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(10_000) });
		return r.ok ? ((await r.json()) as { userName?: string }).userName : undefined;
	} catch {
		return undefined;
	}
}

/** Estado de la sesión propia para el workspace configurado (no toca la red). */
export async function loginStatus(): Promise<void> {
	if (running) return void (await send("waiting", "Esperando al navegador…"));
	const host = await workspace();
	if (!host) return void (await send("none", "Elige un perfil o escribe la URL del workspace"));
	if (await sessions.get(host).catch(() => undefined)) return void (await send("ok", `Sesión iniciada en ${new URL(host).host}`));
	const p = store.settings.profile;
	await send("none", p ? `Sin sesión propia: se usa el CLI (perfil ${p}). Inicia sesión para no depender de él` : "Sin sesión: pulsa «Iniciar sesión»");
}

export async function startLogin(): Promise<void> {
	if (running) return;
	const host = await workspace();
	if (!host) return void (await send("error", "Elige un perfil o escribe la URL del workspace"));
	running = true;
	try {
		await send("waiting", "Esperando al navegador…");
		const session = await login(host, { open: (url) => streamDeck.system.openUrl(url) });
		await sessions.set(host, session);
		const who = await whoAmI(host, session.accessToken);
		streamDeck.logger.info(`Login propio completado en ${new URL(host).host}${who ? ` como ${who}` : ""}`);
		store.client?.access.invalidate();
		void store.refreshNow();
		running = false;
		await send("ok", `Sesión iniciada${who ? ` como ${who}` : ""} en ${new URL(host).host}`);
	} catch (e) {
		running = false;
		streamDeck.logger.warn(`Login fallido: ${(e as Error).message}`);
		await send("error", (e as Error).message);
	} finally {
		running = false;
	}
}

export async function logout(): Promise<void> {
	const host = await workspace();
	if (host) await sessions.delete(host);
	store.client?.access.invalidate();
	void store.refreshNow();
	await loginStatus();
}
