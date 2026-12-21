import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Minimal translator for the texts the plugin draws or reports itself. The source texts are in English and
 * double as keys; translations live in `<language>.json` (`Localization` object) inside the .sdPlugin folder,
 * the same files Stream Deck uses for the manifest. A missing file or key falls back to the English text.
 */
let table: Record<string, string> = {};

/** Select the language (Stream Deck's `info.application.language`, e.g. "es"). */
export function setLanguage(language: string | undefined): void {
	table = language && language !== "en" ? load(language) : {};
}

function load(language: string): Record<string, string> {
	for (const dir of [process.cwd(), join(process.cwd(), "com.alfonsorr.omnigent.sdPlugin")]) {
		const file = join(dir, `${language}.json`);
		if (!existsSync(file)) continue;
		try {
			const loc = JSON.parse(readFileSync(file, "utf8")).Localization;
			return loc && typeof loc === "object" ? loc : {};
		} catch {
			return {};
		}
	}
	return {};
}

/** Translate `key`, replacing `{name}` placeholders with `vars`. */
export function t(key: string, vars?: Record<string, string | number>): string {
	return (table[key] ?? key).replace(/\{(\w+)\}/g, (m, name) => (vars && name in vars ? String(vars[name]) : m));
}
