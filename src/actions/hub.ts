import streamDeck, { action, KeyDownEvent, KeyUpEvent, SingletonAction, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";

import { hubImage } from "../omnigent/render";
import { LONG_PRESS_MS, openInApp, PANEL_PROFILE, store } from "./shared";

/** Botón general «Omnigent»: indica si algo necesita tu atención y lleva al panel de sesiones. */
@action({ UUID: "com.alfonsorr.omnigent.hub" })
export class OmnigentHub extends SingletonAction {
	#keys = new Map<string, { action: any; timer?: NodeJS.Timeout; long: boolean }>();

	constructor() {
		super();
		store.on("update", () => void this.#render());
	}

	override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (!ev.action.isKey()) return;
		this.#keys.set(ev.action.id, { action: ev.action, long: false });
		store.retain();
		await ev.action.setTitle("");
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
		const profile = PANEL_PROFILE[ev.action.device.type];
		if (!profile) return void (await this.#openApp(ev));
		try {
			await streamDeck.profiles.switchToProfile(ev.action.device.id, profile);
		} catch (e) {
			streamDeck.logger.warn(`No se pudo cambiar al panel: ${(e as Error).message}`);
			await this.#openApp(ev);
		}
	}

	async #openApp(ev: { action: { showAlert(): Promise<void> } }): Promise<void> {
		if (!(await openInApp())) await ev.action.showAlert();
	}

	async #render(): Promise<void> {
		const image = hubImage(store.snapshot);
		await Promise.all([...this.#keys.values()].map((k) => k.action.setImage(image)));
	}
}
