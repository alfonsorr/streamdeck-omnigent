import streamDeck, { action, DidReceiveSettingsEvent, KeyDownEvent, KeyUpEvent, SingletonAction, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";

import { hubImage } from "../omnigent/render";
import type { ActionSettings } from "../omnigent/types";
import { startLogin } from "./login";
import { LONG_PRESS_MS, openInApp, PANEL_PROFILE, store } from "./shared";

/** Botón general «Omnigent»: indica si algo necesita tu atención y lleva al panel de sesiones. */
@action({ UUID: "com.alfonsorr.omnigent.hub" })
export class OmnigentHub extends SingletonAction {
	#keys = new Map<string, { action: any; projectId?: string; timer?: NodeJS.Timeout; long: boolean }>();

	constructor() {
		super();
		store.on("update", () => void this.#render());
	}

	override async onWillAppear(ev: WillAppearEvent<ActionSettings>): Promise<void> {
		if (!ev.action.isKey()) return;
		this.#keys.set(ev.action.id, { action: ev.action, projectId: ev.payload.settings.projectId || undefined, long: false });
		store.retain();
		await ev.action.setTitle("");
		await this.#render();
	}

	/** Cada tecla guarda su propio proyecto: cambiarlo en una no toca a las demás. */
	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<ActionSettings>): Promise<void> {
		const k = this.#keys.get(ev.action.id);
		if (!k) return;
		k.projectId = ev.payload.settings.projectId || undefined;
		await this.#render();
	}

	override onWillDisappear(ev: WillDisappearEvent): void {
		const k = this.#keys.get(ev.action.id);
		if (k?.timer) clearTimeout(k.timer);
		if (this.#keys.delete(ev.action.id)) store.release();
	}

	override onKeyDown(ev: KeyDownEvent): void {
		const k = this.#keys.get(ev.action.id);
		if (!k) return;
		k.long = false;
		k.timer = setTimeout(() => {
			k.long = true;
			void this.#openApp(ev);
		}, LONG_PRESS_MS);
	}

	override async onKeyUp(ev: KeyUpEvent): Promise<void> {
		const k = this.#keys.get(ev.action.id);
		if (!k) return;
		clearTimeout(k.timer);
		if (k.long) return;
		if (store.snapshot.status === "unconfigured") return void (await ev.action.showAlert());
		// Session missing or expired: a tap does the same as «Sign in» in the settings panel.
		if (store.snapshot.status === "error" && store.snapshot.canLogin) return void (await startLogin());
		if (store.signingIn) return;
		const profile = PANEL_PROFILE[ev.action.device.type];
		if (!profile) return void (await this.#openApp(ev));
		store.panelProject = k.projectId; // el panel muestra las sesiones del proyecto de esta tecla
		try {
			await streamDeck.profiles.switchToProfile(ev.action.device.id, profile);
		} catch (e) {
			streamDeck.logger.warn(`Could not switch to the panel: ${(e as Error).message}`);
			await this.#openApp(ev);
		}
	}

	async #openApp(ev: { action: { showAlert(): Promise<void> } }): Promise<void> {
		if (!(await openInApp())) await ev.action.showAlert();
	}

	async #render(): Promise<void> {
		await Promise.all([...this.#keys.values()].map((k) => k.action.setImage(hubImage(store.view(k.projectId), store.signingIn, k.projectId ? store.snapshot.projects.get(k.projectId)?.icon : undefined))));
	}
}
