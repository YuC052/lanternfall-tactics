// Lanternfall Tactics — entry program (Node 22).
// Copies the playable game and its screenshots into the output directory
// (MAKEFUN_OUTPUT_DIR, or /output in the grader) and writes dossier.json
// with the vendored make.fun library, exactly as the kit requires.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, type DossierCaps } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}
// The repository is pushed through a text-only channel, so the JPEG
// screenshots also ship base64-encoded under screenshots-src/ and are
// decoded here byte-for-byte when screenshots/ is absent.
const encodedDir = join(here, "screenshots-src");
if (existsSync(encodedDir)) {
  for (const name of readdirSync(encodedDir).sort()) {
    if (!name.endsWith(".b64")) continue;
    const target = join(out, "screenshots", name.slice(0, -4));
    if (!existsSync(target)) {
      writeFileSync(target, Buffer.from(readFileSync(join(encodedDir, name), "utf8"), "base64"));
    }
  }
}

const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};
writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
console.log("Lanternfall Tactics: game, screenshots and dossier.json written to " + out);
