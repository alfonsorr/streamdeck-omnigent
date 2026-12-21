// Prueba de la capa de datos sin Stream Deck (solo lectura):
//   npm run smoke -- databricks <perfil>
//   npm run smoke -- omnigent <url>            (necesita `omni login <url>` hecho)
//   npm run smoke -- proxy <url> [email]
import type { ServerKind } from "../src/omnigent/types";
import { Store } from "../src/omnigent/store";
import { levelOf } from "../src/omnigent/types";

const [kind, target, extra] = process.argv.slice(2) as [ServerKind, string, string?];
if (!["databricks", "omnigent", "proxy"].includes(kind) || !target) {
	console.error("Uso: npm run smoke -- databricks <perfil> | omnigent <url> | proxy <url> [email]");
	process.exit(2);
}
const store = new Store({ info: console.log, warn: console.warn, error: console.error });
store.configure(kind === "databricks" ? { serverKind: kind, profile: target } : { serverKind: kind, serverUrl: target, userEmail: extra });
let snap;
try {
	snap = await store.pollOnce();
} catch (e) {
	console.error(`ERROR (${(e as Error).constructor.name}): ${(e as Error).message}`);
	process.exit(1);
}
console.log(`servidor: ${snap.host}  estado: ${snap.status}  contadores:`, snap.counts);
for (const s of snap.sessions.slice(0, 15)) {
	console.log(`${levelOf(s).padEnd(8)} ${s.status.padEnd(9)} ${s.title.slice(0, 50)}  ${await store.client!.appLink(s.id)}`);
}
for (const a of snap.approvals.values()) console.log("APROBACIÓN", a.sessionId, a.message);
process.exit(0);
