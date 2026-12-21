import streamDeck from "@elgato/streamdeck";

import { resolveWorkspace } from "../omnigent/access";
import { login } from "../omnigent/oauth";
import { sessions } from "../omnigent/sessions";
import { store } from "./shared";
import { t } from "../omnigent/i18n";

type State = "none" | "waiting" | "ok" | "error";
let running = false;

// With the settings panel closed there is nobody to answer: a key press can start the login too.
const send = (state: State, text: string) => streamDeck.ui.sendToPropertyInspector({ event: "loginStatus", state, text }).catch(() => {});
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
	if (running) return void (await send("waiting", t("Waiting for the browser…")));
	const host = await workspace();
	if (!host) return void (await send("none", t("Pick a profile or type the workspace URL")));
	if (await sessions.get(host).catch(() => undefined)) return void (await send("ok", t("Signed in to {host}", { host: new URL(host).host })));
	const p = store.settings.profile;
	await send("none", p ? t("No own session: using the CLI (profile {profile}). Sign in to stop depending on it", { profile: p }) : t("No session: press «Sign in»"));
}

export async function startLogin(): Promise<void> {
	if (running) return;
	const host = await workspace();
	if (!host) return void (await send("error", t("Pick a profile or type the workspace URL")));
	running = true;
	store.signingIn = true;
	try {
		await send("waiting", t("Waiting for the browser…"));
		const session = await login(host, { open: (url) => streamDeck.system.openUrl(url) });
		await sessions.set(host, session);
		const who = await whoAmI(host, session.accessToken);
		streamDeck.logger.info(`Own login completed on ${new URL(host).host}${who ? ` as ${who}` : ""}`);
		store.client?.access.invalidate();
		void store.refreshNow();
		running = false;
		await send("ok", who ? t("Signed in as {user} to {host}", { user: who, host: new URL(host).host }) : t("Signed in to {host}", { host: new URL(host).host }));
	} catch (e) {
		running = false;
		streamDeck.logger.warn(`Login failed: ${(e as Error).message}`);
		await send("error", (e as Error).message);
	} finally {
		running = false;
		store.signingIn = false;
	}
}

export async function logout(): Promise<void> {
	const host = await workspace();
	if (host) await sessions.delete(host);
	store.client?.access.invalidate();
	void store.refreshNow();
	await loginStatus();
}
