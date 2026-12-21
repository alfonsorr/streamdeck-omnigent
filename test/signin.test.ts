import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AuthError } from "../src/omnigent/access";
import { OmnigentClient } from "../src/omnigent/client";
import { hubImage } from "../src/omnigent/render";
import { Store, type Snapshot } from "../src/omnigent/store";

const decode = (uri: string) => decodeURIComponent(uri.slice(uri.indexOf(",") + 1));
const counts = { pending: 0, failed: 0, running: 0, waiting: 0, idle: 0 };
const snap = (extra: Partial<Snapshot>): Snapshot => ({ status: "error", sessions: [], approvals: new Map(), projects: new Map(), counts, ...extra });

describe("key offers signing in when the session is missing or expired", () => {
	it("hub image: sign-in prompt, in-progress state, and plain error otherwise", () => {
		assert.match(decode(hubImage(snap({ canLogin: true, shortMessage: "No session" }))), /Sign-in required[\s\S]*Tap to sign in/);
		assert.match(decode(hubImage(snap({ canLogin: true }), true)), /Waiting for the[\s\S]*browser…/);
		const plain = decode(hubImage(snap({ canLogin: false, shortMessage: "No connection" })));
		assert.match(plain, /No connection/);
		assert.doesNotMatch(plain, /Tap to sign in/);
	});

	it("a rejected token (401) on a Databricks server can be fixed by signing in; on others it cannot", async () => {
		const access = (canSignIn: boolean) => ({ kind: "databricks", label: "x", canSignIn, apiBase: async () => "http://127.0.0.1:1", appBase: async () => "", headers: async () => ({}), invalidate() {} }) as any;
		const fake = (async () => new Response("", { status: 401 })) as typeof fetch;
		for (const [canSignIn, expected] of [[true, true], [false, false]] as const) {
			const c = new OmnigentClient(access(canSignIn), fake);
			await assert.rejects(c.listSessions(), (e: any) => e instanceof AuthError && e.canLogin === expected);
		}
	});

	it("signingIn notifies once per change", () => {
		const store = new Store({ info() {}, warn() {}, error() {} });
		let n = 0;
		store.on("update", () => n++);
		store.signingIn = true;
		store.signingIn = true;
		store.signingIn = false;
		assert.equal(n, 2);
	});
});
