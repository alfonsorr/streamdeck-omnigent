import streamDeck, { action, KeyUpEvent, SingletonAction, WillAppearEvent } from "@elgato/streamdeck";

import { backImage } from "../omnigent/render";

/** Vuelve al perfil que estaba activo antes de entrar en el panel de Omnigent. */
@action({ UUID: "com.alfonsorr.omnigent.back" })
export class BackToPrevious extends SingletonAction {
	override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (!ev.action.isKey()) return;
		await ev.action.setTitle("");
		await ev.action.setImage(backImage());
	}

	override async onKeyUp(ev: KeyUpEvent): Promise<void> {
		try {
			await streamDeck.profiles.switchToProfile(ev.action.device.id);
		} catch (e) {
			streamDeck.logger.warn(`No se pudo volver: ${(e as Error).message}`);
			await ev.action.showAlert();
		}
	}
}
