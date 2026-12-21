// Vuelca a /tmp/omnigent-preview/*.svg las teclas en cada estado: npm run preview
import { mkdirSync, writeFileSync } from "node:fs";
import { backImage, emptySlot, hubImage, slotImage } from "../src/omnigent/render";
import type { Snapshot } from "../src/omnigent/store";
import type { SessionSummary } from "../src/omnigent/types";

const dir = "/tmp/omnigent-preview";
mkdirSync(dir, { recursive: true });
const save = (n: string, uri: string) => writeFileSync(`${dir}/${n}.svg`, decodeURIComponent(uri.split(",", 2)[1] ?? uri.slice(uri.indexOf(",") + 1)));
const now = Date.now() / 1000;
const s = (o: Partial<SessionSummary>): SessionSummary => ({ id: "1", title: "AAP 838 - Router multipregunta", status: "idle", blockedOn: null, pendingCount: 0, pendingRevision: 0, updatedAt: now - 300, ...o });
const snap = (counts: Partial<Snapshot["counts"]>, status: Snapshot["status"] = "ok"): Snapshot => ({ status, message: "Acceso denegado (303)", sessions: [], approvals: new Map(), counts: { pending: 0, failed: 0, running: 0, waiting: 0, idle: 0, ...counts } });

save("hub-pending", hubImage(snap({ pending: 2, running: 3 })));
save("hub-running", hubImage(snap({ running: 3 })));
save("hub-failed", hubImage(snap({ failed: 1 })));
save("hub-idle", hubImage(snap({})));
save("hub-project-pending", hubImage(snap({ pending: 2, running: 3 }), false, "🤖"));
save("hub-project-running", hubImage(snap({ running: 3 }), false, "🤖"));
save("hub-project-idle", hubImage(snap({}), false, "📈"));
save("hub-unconfigured", hubImage(snap({}, "unconfigured")));
save("hub-error", hubImage({ ...snap({}, "error"), shortMessage: "Sin sesión: haz login" }));
save("slot-pending", slotImage(s({ pendingCount: 1 }), { sessionId: "1", targetSessionId: "1", elicitationId: "e", message: "Run: rm -rf /tmp/cache && git push --force origin develop" }, "mantén=sí · doble=no", "🤖"));
save("slot-running", slotImage(s({ status: "running", updatedAt: now - 20 }), undefined, "", "🤖"));
save("slot-waiting", slotImage(s({ status: "waiting" }), undefined, "", "🤖"));
save("slot-failed", slotImage(s({ status: "failed", title: "Error de hidratación en html" }), undefined, "", "🤖"));
save("slot-idle", slotImage(s({ title: "Ahorro de espacio en worktrees con uv", updatedAt: now - 3600 * 5 }), undefined, ""));
save("slot-empty", emptySlot());
save("back", backImage());
console.log("ok →", dir);
