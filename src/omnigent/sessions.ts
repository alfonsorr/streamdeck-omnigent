import { execFile } from "node:child_process";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import type { Session } from "./oauth";

const exec = promisify(execFile);
const SERVICE = "com.alfonsorr.streamdeck-omnigent";

/** Dónde se guardan las sesiones propias (access y refresh token), por workspace. */
export interface SessionStore {
	get(host: string): Promise<Session | undefined>;
	set(host: string, session: Session): Promise<void>;
	delete(host: string): Promise<void>;
}

/** macOS: llavero del sistema (`security`). */
export class KeychainStore implements SessionStore {
	constructor(private readonly service = SERVICE) {}

	async get(host: string) {
		try {
			const { stdout } = await exec("security", ["find-generic-password", "-s", this.service, "-a", host, "-w"]);
			return JSON.parse(stdout.trim()) as Session;
		} catch {
			return undefined; // no existe (código 44) o ilegible
		}
	}

	async set(host: string, session: Session) {
		await exec("security", ["add-generic-password", "-U", "-s", this.service, "-a", host, "-w", JSON.stringify(session)]);
	}

	async delete(host: string) {
		await exec("security", ["delete-generic-password", "-s", this.service, "-a", host]).catch(() => undefined);
	}
}

/** Resto de sistemas: fichero con permisos de solo usuario. */
export class FileStore implements SessionStore {
	constructor(private readonly file = path.join(process.env.APPDATA || path.join(homedir(), ".config"), "streamdeck-omnigent", "sessions.json")) {}

	async #read(): Promise<Record<string, Session>> {
		try {
			return JSON.parse(await readFile(this.file, "utf8"));
		} catch {
			return {};
		}
	}

	async #write(data: Record<string, Session>) {
		await mkdir(path.dirname(this.file), { recursive: true, mode: 0o700 });
		const tmp = `${this.file}.${process.pid}.tmp`;
		await writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
		await chmod(tmp, 0o600);
		await rename(tmp, this.file);
	}

	async get(host: string) {
		return (await this.#read())[host];
	}

	async set(host: string, session: Session) {
		await this.#write({ ...(await this.#read()), [host]: session });
	}

	async delete(host: string) {
		const data = await this.#read();
		delete data[host];
		await this.#write(data);
	}
}

export const sessions: SessionStore = process.platform === "darwin" ? new KeychainStore() : new FileStore();
