// Genera los perfiles (.streamDeckProfile) que el plugin incluye: un panel de sesiones por modelo de deck.
// Cada panel lleva la tecla «Volver» arriba a la izquierda y todo lo demás son huecos de sesión.
// Uso: node scripts/build-profiles.mjs   (se ejecuta solo con `npm run build`)
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const PLUGIN = "com.alfonsorr.omnigent";
const OUT = path.resolve(`${PLUGIN}.sdPlugin/profiles`);

// DeviceModel: códigos reales tomados de perfiles de Elgato (Stream Deck, Mini y XL).
const DECKS = [
	{ name: "Omnigent", model: "20GBA9901", columns: 5, rows: 3, uuid: "6C0E2D3A-4F1B-4B8E-9A52-7D1E5C3A9F01" },
	{ name: "Omnigent Mini", model: "20GAI9901", columns: 3, rows: 2, uuid: "6C0E2D3A-4F1B-4B8E-9A52-7D1E5C3A9F02" },
	{ name: "Omnigent XL", model: "20GAT9901", columns: 8, rows: 4, uuid: "6C0E2D3A-4F1B-4B8E-9A52-7D1E5C3A9F03" },
];

const key = (name, uuid) => ({
	Name: name,
	Settings: null,
	State: 0,
	States: [{ FFamily: "", FSize: "18", FStyle: "", FUnderline: "off", Image: "", Title: "", TitleAlignment: "middle", TitleColor: "#ededff", TitleShow: "" }],
	UUID: uuid,
});

mkdirSync(OUT, { recursive: true });
for (const d of DECKS) {
	const actions = {};
	for (let row = 0; row < d.rows; row++)
		for (let col = 0; col < d.columns; col++)
			actions[`${col},${row}`] = col === 0 && row === 0 ? key("Volver", `${PLUGIN}.back`) : key("Sesión", `${PLUGIN}.slot`);
	const manifest = { Actions: actions, DeviceModel: d.model, InstalledByPluginUUID: PLUGIN, Name: d.name, PreconfiguredName: `profiles/${d.name}`, Version: "1.0" };

	const tmp = mkdtempSync(path.join(tmpdir(), "sdprofile-"));
	const dir = path.join(tmp, `${d.uuid}.sdProfile`);
	mkdirSync(dir);
	writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
	const file = path.join(OUT, `${d.name}.streamDeckProfile`);
	rmSync(file, { force: true });
	execFileSync("zip", ["-q", "-r", "-X", file, `${d.uuid}.sdProfile`], { cwd: tmp });
	rmSync(tmp, { recursive: true, force: true });
	console.log(`perfil: ${path.relative(process.cwd(), file)} (${d.columns}x${d.rows})`);
}
