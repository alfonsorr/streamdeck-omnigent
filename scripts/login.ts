// Login desde la terminal (misma lógica que el botón de los ajustes): npm run login -- <url-workspace | perfil>
import { execFile } from "node:child_process";

import { resolveWorkspace } from "../src/omnigent/access";
import { login } from "../src/omnigent/oauth";
import { sessions } from "../src/omnigent/sessions";

const arg = process.argv[2];
if (!arg) {
	console.error("Uso: npm run login -- <url-del-workspace | perfil de ~/.databrickscfg>");
	process.exit(2);
}
const host = await resolveWorkspace(/^https?:\/\/|\./.test(arg) ? { workspaceUrl: arg } : { profile: arg });
if (!host) {
	console.error(`No encuentro el workspace para '${arg}'`);
	process.exit(1);
}
console.log(`Abriendo el navegador para iniciar sesión en ${host} …`);
try {
	const s = await login(host, { open: async (url) => void execFile(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [url]) });
	await sessions.set(host, s);
	const me = await fetch(`${host}/api/2.0/preview/scim/v2/Me`, { headers: { Authorization: `Bearer ${s.accessToken}` } }).then((r) => r.json() as Promise<{ userName?: string }>).catch(() => ({}) as { userName?: string });
	console.log(`Sesión guardada${me.userName ? ` para ${me.userName}` : ""}. Caduca el token en ${Math.round((s.expiresAt - Date.now()) / 60000)} min y se renueva sola.`);
	process.exit(0);
} catch (e) {
	console.error(`Error: ${(e as Error).message}`);
	process.exit(1);
}
