// Preferred screenshot route when a desktop Chrome/Chromium is available:
//   npm i playwright-core && npx playwright install chromium
//   node tools/shots.mjs
// Shoots the game's staged #shot-* states and smoke-tests a full battle
// (ally turns wait, enemy AI plays) until the end overlay appears.
import { chromium } from "playwright-core";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const base = pathToFileURL(join(root, "game/index.html")).href;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1240, height: 800 } });
page.on("pageerror", e => console.log("PAGEERROR:", e.message));

for (const [file, hash] of [
  ["1-move-range.png", "shot-move"],
  ["2-attack-forecast.png", "shot-attack"],
  ["3-bridge-clash.png", "shot-clash"],
  ["4-victory.png", "shot-victory"],
]) {
  await page.goto(base + "#" + hash);
  await page.waitForTimeout(900);
  await page.screenshot({ path: join(root, "screenshots", file) });
  console.log("shot", file);
}

await page.goto(base);
await page.waitForTimeout(500);
await page.click("#overlay-btn");
let ended = false;
for (let i = 0; i < 220 && !ended; i++) {
  await page.waitForTimeout(420);
  const state = await page.evaluate(() => ({
    over: !document.getElementById("overlay").classList.contains("hidden"),
    title: document.getElementById("overlay-title").textContent,
    waitEnabled: !document.getElementById("btn-wait").disabled,
  }));
  if (state.over) { console.log("BATTLE ENDED:", state.title); ended = true; }
  else if (state.waitEnabled) await page.click("#btn-wait");
}
console.log(ended ? "SMOKE-OK battle reaches an ending" : "SMOKE-FAIL battle did not end");
await browser.close();
