import type { Snapshot } from "./store";
import { levelOf, type Level, type PendingApproval, type SessionSummary } from "./types";
import { t } from "./i18n";

const COLOR: Record<Level, string> = {
	pending: "#F59E0B",
	failed: "#EF4444",
	running: "#22C55E",
	waiting: "#38BDF8",
	idle: "#6B7280",
};
const LABEL: Record<Level, string> = {
	pending: "NEEDS YOUR OK",
	failed: "FAILED",
	running: "WORKING",
	waiting: "YOUR TURN",
	idle: "IDLE",
};
const BG = "#0F172A";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Parte un texto en líneas de como mucho `width` caracteres (máximo `lines`, con «…» si sobra). */
export function wrap(text: string, width: number, lines: number): string[] {
	const words = text.replace(/\s+/g, " ").trim().split(" ");
	const out: string[] = [];
	let cur = "";
	for (let w of words) {
		while (w.length > width) {
			if (cur) (out.push(cur), (cur = ""));
			out.push(w.slice(0, width));
			w = w.slice(width);
		}
		if (!cur) cur = w;
		else if ((cur + " " + w).length <= width) cur += " " + w;
		else (out.push(cur), (cur = w));
	}
	if (cur) out.push(cur);
	if (out.length > lines) {
		out.length = lines;
		out[lines - 1] = out[lines - 1].slice(0, Math.max(0, width - 1)) + "…";
	}
	return out;
}

const lines = (ls: string[], x: number, y: number, size: number, fill: string, weight = 600, gap = 1.2) =>
	ls.map((l, i) => `<text x="${x}" y="${y + i * size * gap}" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(l)}</text>`).join("");

const svg = (body: string) =>
	`data:image/svg+xml;charset=utf8,${encodeURIComponent(
		`<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144" font-family="Helvetica, Arial, sans-serif"><rect width="144" height="144" fill="${BG}"/>${body}</svg>`,
	)}`;

function ago(updatedAt: number): string {
	const m = Math.max(0, Math.round((Date.now() / 1000 - updatedAt) / 60));
	if (m < 1) return t("now");
	if (m < 60) return t("{m} min ago", { m });
	const h = Math.round(m / 60);
	return h < 24 ? t("{h} h ago", { h }) : t("{d} d ago", { d: Math.round(h / 24) });
}

const triangle = (x: number, y: number, c: string) =>
	`<path d="M${x} ${y + 16} L${x + 9} ${y} L${x + 18} ${y + 16} Z" fill="${c}"/><rect x="${x + 8}" y="${y + 6}" width="2" height="5" fill="${BG}"/><rect x="${x + 8}" y="${y + 12}" width="2" height="2" fill="${BG}"/>`;

export function emptySlot(): string {
	return svg(`<rect x="6" y="6" width="132" height="132" rx="14" fill="none" stroke="#1E293B" stroke-width="2" stroke-dasharray="6 6"/>`);
}

/** Icono (emoji) del proyecto como marca de agua: grande y muy tenue, para que el texto se lea por encima. */
const projectWatermark = (icon: string | undefined) =>
	icon ? `<text x="72" y="112" text-anchor="middle" font-size="112" opacity="0.2" font-family="Apple Color Emoji, Segoe UI Emoji, Noto Color Emoji, sans-serif">${esc(icon)}</text>` : "";

export function slotImage(s: SessionSummary, approval: PendingApproval | undefined, hint: string, projectIcon?: string): string {
	const level = levelOf(s);
	const c = COLOR[level];
	const strip = `<rect x="0" y="0" width="144" height="8" fill="${c}"/>`;
	if (level === "pending") {
		return svg(
			strip +
				projectWatermark(projectIcon) +
				triangle(8, 16, c) +
				`<text x="32" y="30" font-size="16" font-weight="700" fill="${c}">${esc(t("Approve?"))}</text>` +
				lines(wrap(s.title, 22, 1), 8, 48, 11, "#94A3B8", 500) +
				lines(wrap(approval?.message ?? t("Approval required"), 15, 4), 8, 68, 15, "#F8FAFC", 600) +
				`<text x="8" y="136" font-size="11" fill="${c}" font-weight="600">${esc(hint)}</text>`,
		);
	}
	const detail = level === "running" && s.blockedOn ? s.blockedOn : ago(s.updatedAt);
	return svg(
		strip +
			projectWatermark(projectIcon) +
			lines(wrap(s.title, 12, 3), 8, 34, 17, "#F8FAFC", 600, 1.22) +
			`<circle cx="14" cy="112" r="5" fill="${c}"/>` +
			`<text x="25" y="116" font-size="12" font-weight="700" fill="${c}">${esc(t(LABEL[level]))}</text>` +
			`<text x="8" y="134" font-size="11" fill="#94A3B8">${esc(wrap(detail, 22, 1)[0] ?? "")}</text>`,
	);
}

export function hubImage(snap: Snapshot, signingIn = false, projectIcon?: string): string {
	const head = projectWatermark(projectIcon) + `<text x="72" y="26" text-anchor="middle" font-size="15" font-weight="700" fill="#E2E8F0">Omnigent</text>`;
	if (snap.status === "unconfigured") {
		return svg(head + `<circle cx="72" cy="78" r="30" fill="none" stroke="${COLOR.idle}" stroke-width="6"/>` + `<text x="72" y="84" text-anchor="middle" font-size="26" font-weight="700" fill="${COLOR.idle}">?</text>` + `<text x="72" y="132" text-anchor="middle" font-size="12" fill="#94A3B8">${esc(t("Set up"))}</text>`);
	}
	if (signingIn) {
		return svg(head + `<circle cx="72" cy="70" r="26" fill="none" stroke="${COLOR.pending}" stroke-width="6" stroke-dasharray="14 8"/>` + `<text x="72" y="80" text-anchor="middle" font-size="30" font-weight="700" fill="${COLOR.pending}">…</text>` + lines(wrap(t("Waiting for the browser…"), 18, 2), 72, 123, 12, "#CBD5E1", 600, 1.15).replace(/<text /g, '<text text-anchor="middle" '));
	}
	if (snap.status === "error" && snap.canLogin) {
		// La sesión de Databricks falta o caducó: un toque abre el navegador para iniciar sesión.
		return svg(head + `<circle cx="72" cy="70" r="26" fill="none" stroke="${COLOR.pending}" stroke-width="6"/>` + `<text x="72" y="80" text-anchor="middle" font-size="30" font-weight="700" fill="${COLOR.pending}">!</text>` + [t("Sign-in required"), t("Tap to sign in")].map((l, i) => `<text x="72" y="${123 + i * 14}" text-anchor="middle" font-size="12" font-weight="600" fill="${i ? COLOR.pending : "#CBD5E1"}">${esc(wrap(l, 20, 1)[0])}</text>`).join(""));
	}
	if (snap.status === "error" && !snap.sessions.length) {
		const msg = wrap(snap.shortMessage ?? snap.message ?? t("No connection"), 18, 2);
		return svg(head + `<circle cx="72" cy="70" r="26" fill="none" stroke="${COLOR.failed}" stroke-width="6"/>` + `<text x="72" y="80" text-anchor="middle" font-size="30" font-weight="700" fill="${COLOR.failed}">!</text>` + msg.map((l, i) => `<text x="72" y="${123 + i * 14}" text-anchor="middle" font-size="12" font-weight="600" fill="#CBD5E1">${esc(l)}</text>`).join(""));
	}
	const { pending, failed, running, waiting } = snap.counts;
	let level: Level = "idle";
	let big = "0";
	let sub = t("all quiet");
	if (pending > 0) ((level = "pending"), (big = String(pending)), (sub = pending === 1 ? t("needs your OK") : t("need your OK")));
	else if (failed > 0) ((level = "failed"), (big = String(failed)), (sub = failed === 1 ? t("has failed") : t("have failed")));
	else if (running > 0) ((level = "running"), (big = String(running)), (sub = t("working")));
	else if (waiting > 0) ((level = "waiting"), (big = String(waiting)), (sub = t("waiting for you")));
	const c = COLOR[level];
	return svg(
		head +
			`<circle cx="72" cy="78" r="32" fill="${c}" fill-opacity="0.16" stroke="${c}" stroke-width="6"/>` +
			`<text x="72" y="90" text-anchor="middle" font-size="34" font-weight="700" fill="${c}">${big}</text>` +
			`<text x="72" y="132" text-anchor="middle" font-size="13" font-weight="600" fill="#CBD5E1">${esc(sub)}</text>`,
	);
}

export function backImage(): string {
	return svg(`<path d="M86 36 L50 72 L86 108" fill="none" stroke="#E2E8F0" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>` + `<text x="72" y="134" text-anchor="middle" font-size="13" font-weight="600" fill="#94A3B8">${esc(t("Back"))}</text>`);
}
