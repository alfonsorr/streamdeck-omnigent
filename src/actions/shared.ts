import { execFile } from "node:child_process";

import streamDeck from "@elgato/streamdeck";

import { Store } from "../omnigent/store";
import type { GlobalSettings } from "../omnigent/types";

export const store = new Store({
	info: (m) => streamDeck.logger.info(m),
	warn: (m) => streamDeck.logger.warn(m),
	error: (m) => streamDeck.logger.error(m),
});

export const LONG_PRESS_MS = 650;
export const DOUBLE_TAP_MS = 400;

/** Perfil incluido en el plugin para cada tipo de dispositivo (ver scripts/build-profiles.mjs). */
export const PANEL_PROFILE: Record<number, string> = {
	0: "profiles/Omnigent",
	1: "profiles/Omnigent Mini",
	2: "profiles/Omnigent XL",
};

/** Abre una URL con el manejador del sistema (necesario para esquemas propios como omnigent://; openUrl del SDK es para el navegador). */
function openExternal(url: string): Promise<void> {
	const [cmd, args]: [string, string[]] =
		process.platform === "darwin" ? ["open", [url]] : process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : ["xdg-open", [url]];
	return new Promise((resolve, reject) => execFile(cmd, args, (err) => (err ? reject(err) : resolve())));
}

/** Abre una sesión (o la home) en la app de Omnigent; si el servidor no admite enlaces omnigent://, en el navegador. */
export async function openInApp(sessionId?: string): Promise<boolean> {
	const client = store.client;
	if (!client) {
		streamDeck.logger.warn("openInApp: no hay cliente configurado");
		return false;
	}
	try {
		const url = await client.appLink(sessionId);
		streamDeck.logger.info(`Abriendo ${url}`);
		await openExternal(url);
		return true;
	} catch (e) {
		streamDeck.logger.error(`openInApp falló: ${(e as Error).message}`);
		return false;
	}
}

export async function loadSettings(): Promise<GlobalSettings> {
	return streamDeck.settings.getGlobalSettings<GlobalSettings>();
}
