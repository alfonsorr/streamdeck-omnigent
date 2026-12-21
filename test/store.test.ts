import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { Store, type Snapshot } from "../src/omnigent/store";
import type { SessionSummary } from "../src/omnigent/types";

const session = (id: string, projectId: string | null, status: SessionSummary["status"] = "idle", pendingCount = 0): SessionSummary => ({
	id,
	title: id,
	status,
	blockedOn: null,
	pendingCount,
	pendingRevision: 0,
	updatedAt: 0,
	projectId,
});

function storeWith(sessions: SessionSummary[]): Store {
	const store = new Store({ info() {}, warn() {}, error() {} });
	const counts = { pending: 0, failed: 0, running: 0, waiting: 0, idle: 0 };
	store.snapshot = { status: "ok", sessions, approvals: new Map(), projects: new Map(), counts } as Snapshot;
	return store;
}

describe("Store.view: each key gets its own project scope", () => {
	const store = storeWith([session("a", "P1", "running"), session("b", "P2", "running"), session("c", "P1", "idle", 1), session("d", null, "failed")]);

	it("no project = every session", () => {
		assert.deepEqual(store.view().sessions.map((s) => s.id), ["a", "b", "c", "d"]);
		assert.deepEqual(store.view("").sessions.map((s) => s.id), ["a", "b", "c", "d"]);
	});

	it("a project keeps only its sessions and recounts them", () => {
		const v = store.view("P1");
		assert.deepEqual(v.sessions.map((s) => s.id), ["a", "c"]);
		assert.deepEqual(v.counts, { pending: 1, failed: 0, running: 1, waiting: 0, idle: 0 });
	});

	it("two views do not affect each other or the shared snapshot", () => {
		const p1 = store.view("P1");
		const p2 = store.view("P2");
		assert.deepEqual(p2.sessions.map((s) => s.id), ["b"]);
		assert.deepEqual(p1.sessions.map((s) => s.id), ["a", "c"]);
		assert.equal(store.snapshot.sessions.length, 4);
	});

	it("an unknown project is empty, not everything", () => {
		assert.equal(store.view("nope").sessions.length, 0);
	});

	it("panelProject notifies only when it changes", () => {
		let updates = 0;
		store.on("update", () => updates++);
		store.panelProject = "P1";
		store.panelProject = "P1";
		store.panelProject = "";
		assert.equal(updates, 2);
		assert.equal(store.panelProject, undefined);
	});
});
