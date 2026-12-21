import streamDeck, { action, KeyDownEvent, KeyUpEvent, SingletonAction, WillAppearEvent, WillDisappearEvent } from "@elgato/streamdeck";

import { emptySlot, slotImage } from "../omnigent/render";
import { levelOf, type PendingApproval } from "../omnigent/types";
import { DOUBLE_TAP_MS, LONG_PRESS_MS, openInApp, store } from "./shared";
import { t } from "../omnigent/i18n";

interface Key {
	action: any;
	deviceId: string;
	column: number;
	row: number;
	timer?: NodeJS.Timeout;
	long: boolean;
	lastTap: number;
	tapTimer?: NodeJS.Timeout;
}

/**
 * Hueco de sesión. Cada hueco muestra la sesión que le corresponde según su posición en el deck
 * (de izquierda a derecha y de arriba abajo), con las que piden atención primero.
 */
@action({ UUID: "com.alfonsorr.omnigent.slot" })
export class SessionSlot extends SingletonAction {
	#keys = new Map<string, Key>();

	constructor() {
		super();
		store.on("update", () => void this.#render());
	}

	override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (!ev.action.isKey()) return;
		const c = ev.action.coordinates;
		this.#keys.set(ev.action.id, { action: ev.action, deviceId: ev.action.device.id, column: c?.column ?? 0, row: c?.row ?? 0, long: false, lastTap: 0 });
		store.retain();
		await ev.action.setTitle("");
		await this.#render();
	}

	override onWillDisappear(ev: WillDisappearEvent): void {
		const k = this.#keys.get(ev.action.id);
		if (k) (clearTimeout(k.timer), clearTimeout(k.tapTimer));
		if (this.#keys.delete(ev.action.id)) store.release();
		void this.#render();
	}

	/** Sesión (y su aprobación) asignada a una tecla. */
	#assigned(key: Key) {
		const mine = [...this.#keys.values()].filter((k) => k.deviceId === key.deviceId).sort((a, b) => a.row - b.row || a.column - b.column);
		const session = store.snapshot.sessions[mine.indexOf(key)];
		return { session, approval: session ? store.snapshot.approvals.get(session.id) : undefined };
	}

	async #render(): Promise<void> {
		const fast = store.settings.approvalMode === "fast";
		const hint = fast ? t("tap=yes · hold=no") : t("hold=yes · double=no");
		await Promise.all(
			[...this.#keys.values()].map((k) => {
				const { session, approval } = this.#assigned(k);
				return k.action.setImage(session ? slotImage(session, approval, hint, session.projectId ? store.snapshot.projects.get(session.projectId)?.icon : undefined) : emptySlot());
			}),
		);
	}

	override onKeyDown(ev: KeyDownEvent): void {
		const k = this.#keys.get(ev.action.id);
		if (!k) return;
		k.long = false;
		k.timer = setTimeout(() => {
			k.long = true;
			void this.#gesture(k, "long");
		}, LONG_PRESS_MS);
	}

	override onKeyUp(ev: KeyUpEvent): void {
		const k = this.#keys.get(ev.action.id);
		if (!k) return;
		clearTimeout(k.timer);
		if (k.long) return;
		const { session, approval } = this.#assigned(k);
		// Con una aprobación pendiente en modo seguro, un toque abre la sesión y dos seguidos deniegan.
		if (session && approval && store.settings.approvalMode !== "fast") {
			const now = Date.now();
			if (now - k.lastTap < DOUBLE_TAP_MS) {
				clearTimeout(k.tapTimer);
				k.lastTap = 0;
				return void this.#gesture(k, "double");
			}
			k.lastTap = now;
			k.tapTimer = setTimeout(() => void this.#gesture(k, "tap"), DOUBLE_TAP_MS);
			return;
		}
		void this.#gesture(k, "tap");
	}

	async #gesture(k: Key, g: "tap" | "long" | "double"): Promise<void> {
		const { session, approval } = this.#assigned(k);
		streamDeck.logger.info(`Gesture ${g} at (${k.column},${k.row}): session ${session?.id ?? "none"}${approval ? " with approval" : ""}`);
		if (!session) return void (await k.action.showAlert());
		if (approval && levelOf(session) === "pending") {
			const fast = store.settings.approvalMode === "fast";
			const verdict = fast ? (g === "tap" ? "accept" : g === "long" ? "decline" : undefined) : g === "long" ? "accept" : g === "double" ? "decline" : undefined;
			if (verdict) return this.#answer(k, approval, verdict);
		}
		if (g === "tap" || g === "long") {
			if (!(await openInApp(session.id))) await k.action.showAlert();
		}
	}

	async #answer(k: Key, approval: PendingApproval, verdict: "accept" | "decline"): Promise<void> {
		try {
			await store.resolve(approval, verdict);
			streamDeck.logger.info(`Approval ${approval.elicitationId} of ${approval.sessionId}: ${verdict}`);
			await k.action.showOk();
		} catch (e) {
			streamDeck.logger.error(`Could not answer: ${(e as Error).message}`);
			await k.action.showAlert();
		}
	}
}
