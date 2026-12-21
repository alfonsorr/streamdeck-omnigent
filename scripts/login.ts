// Terminal login (same logic as the settings button): npm run login -- <workspace-url | profile>
import { execFile } from "node:child_process";

import { resolveWorkspace } from "../src/omnigent/access";
import { login } from "../src/omnigent/oauth";
import { sessions } from "../src/omnigent/sessions";

const arg = process.argv[2];
if (!arg) {
	console.error("Usage: npm run login -- <workspace-url | profile from ~/.databrickscfg>");
	process.exit(2);
}
const host = await resolveWorkspace(/^https?:\/\/|\./.test(arg) ? { workspaceUrl: arg } : { profile: arg });
if (!host) {
	console.error(`Workspace not found for '${arg}'`);
	process.exit(1);
}
console.log(`Opening the browser to sign in to ${host} …`);
try {
	const s = await login(host, { open: async (url) => void execFile(process.platform === "darwin" ? "open" : process.platform === "win32" ? "explorer" : "xdg-open", [url]) });
	await sessions.set(host, s);
	const me = await fetch(`${host}/api/2.0/preview/scim/v2/Me`, { headers: { Authorization: `Bearer ${s.accessToken}` } }).then((r) => r.json() as Promise<{ userName?: string }>).catch(() => ({}) as { userName?: string });
	console.log(`Session saved${me.userName ? ` for ${me.userName}` : ""}. The token expires in ${Math.round((s.expiresAt - Date.now()) / 60000)} min and renews itself.`);
	process.exit(0);
} catch (e) {
	console.error(`Error: ${(e as Error).message}`);
	process.exit(1);
}
