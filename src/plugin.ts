import streamDeck from "@elgato/streamdeck";

import { BackToPrevious } from "./actions/back";
import { loginStatus, logout, startLogin } from "./actions/login";
import { OmnigentHub } from "./actions/hub";
import { loadSettings, store } from "./actions/shared";
import { SessionSlot } from "./actions/slot";
import { listProfiles } from "./omnigent/access";
import type { GlobalSettings } from "./omnigent/types";
import { setLanguage, t } from "./omnigent/i18n";

streamDeck.logger.setLevel("info");

streamDeck.actions.registerAction(new OmnigentHub());
streamDeck.actions.registerAction(new SessionSlot());
streamDeck.actions.registerAction(new BackToPrevious());

// Los ajustes globales (perfil de Databricks, modo de aprobación…) se editan en el panel de la tecla «Omnigent».
streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((ev) => store.configure(ev.settings));

// Mensajes del panel de ajustes: lista de perfiles (datasource="getProfiles") y botones de sesión propia.
streamDeck.ui.onSendToPlugin<{ event?: string }>(async (ev) => {
	switch (ev.payload?.event) {
		case "getProfiles": {
			const profiles = await listProfiles();
			return streamDeck.ui.sendToPropertyInspector({
				event: "getProfiles",
				items: profiles.map((p) => ({ label: `${p.name}  ·  ${p.host.replace(/^https?:\/\//, "")}`, value: p.name })),
			});
		}
		case "getProjects": {
			const projects = await store.client?.listProjects().catch(() => []);
			return streamDeck.ui.sendToPropertyInspector({
				event: "getProjects",
				items: [{ label: t("All projects"), value: "" }, ...(projects ?? []).map((p) => ({ label: p.icon ? `${p.icon}  ${p.name}` : p.name, value: p.id }))],
			});
		}
		case "loginStatus":
			return loginStatus();
		case "login":
			return startLogin();
		case "logout":
			return logout();
	}
});

await streamDeck.connect();
setLanguage(streamDeck.info.application.language);
streamDeck.logger.info(`Language: ${streamDeck.info.application.language}`);
store.configure(await loadSettings());
