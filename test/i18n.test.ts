import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";

import { setLanguage, t } from "../src/omnigent/i18n";

const PLUGIN = "com.alfonsorr.omnigent.sdPlugin";

function sources(dir: string): string[] {
	return readdirSync(dir).flatMap((f) => {
		const p = join(dir, f);
		return statSync(p).isDirectory() ? sources(p) : p.endsWith(".ts") ? [p] : [];
	});
}

/** Every literal passed to t(...) in the sources, plus the level labels that are translated indirectly. */
function usedKeys(): Set<string> {
	const keys = new Set(["NEEDS YOUR OK", "FAILED", "WORKING", "WAITS FOR YOU", "IDLE"]);
	for (const f of sources("src")) {
		for (const m of readFileSync(f, "utf8").matchAll(/\bt\(\s*(["`])((?:\\.|(?!\1).)*)\1/g)) keys.add(m[2]);
	}
	return keys;
}

const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe("i18n", () => {
	afterEach(() => setLanguage("en"));

	it("English (and unknown languages) return the source text and fill placeholders", () => {
		setLanguage("en");
		assert.equal(t("{m} min ago", { m: 5 }), "5 min ago");
		setLanguage("xx");
		assert.equal(t("now"), "now");
		assert.equal(t("{h} h ago"), "{h} h ago"); // missing variable stays visible
	});

	it("Spanish translates and keeps placeholders", () => {
		setLanguage("es");
		assert.equal(t("now"), "ahora");
		assert.equal(t("{m} min ago", { m: 5 }), "hace 5 min");
		assert.equal(t("Signed in as {user} to {host}", { user: "a@b.c", host: "h" }), "Sesión iniciada como a@b.c en h");
	});

	it("es.json covers every text used in the code, with the same placeholders and no leftovers", () => {
		const es = JSON.parse(readFileSync(join(PLUGIN, "es.json"), "utf8")).Localization as Record<string, string>;
		const used = usedKeys();
		for (const key of used) {
			assert.ok(key in es, `missing Spanish translation: ${key}`);
			assert.deepEqual(placeholders(es[key]), placeholders(key), `placeholders differ: ${key}`);
		}
		for (const key of Object.keys(es)) assert.ok(used.has(key), `unused translation: ${key}`);
	});

	it("manifest has an English base and es.json names every action", () => {
		const manifest = JSON.parse(readFileSync(join(PLUGIN, "manifest.json"), "utf8"));
		const es = JSON.parse(readFileSync(join(PLUGIN, "es.json"), "utf8"));
		for (const a of manifest.Actions) {
			assert.ok(es[a.UUID]?.Name && es[a.UUID]?.Tooltip, `es.json lacks ${a.UUID}`);
			assert.match(a.Tooltip, /^[\x20-\x7E]+$/, "manifest tooltips are plain English");
		}
	});
});
