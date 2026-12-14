// Offline screenshot renderer: executes the game's own canvas draw code
// (game/game.js) against a recording 2D context, then tools/rasterize.py
// rasterizes the recorded ops. Use tools/shots.mjs instead when a desktop
// Chrome is available — that is the preferred way to shoot the entry.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const gameSrc = readFileSync(join(root, "game/game.js"), "utf8");

function makeCtx(ops) {
  const state = { fillStyle: "#000", strokeStyle: "#000", lineWidth: 1,
    font: "10px sans-serif", textAlign: "left", globalAlpha: 1, lineCap: "butt" };
  const grad = (kind, coords) => ({ __grad: kind, coords, stops: [],
    addColorStop(off, color) { this.stops.push([off, color]); } });
  const ser = v => (v && v.__grad) ? { grad: v.__grad, coords: v.coords, stops: v.stops } : v;
  const rec = (op, args) => ops.push({ op, args, state: { ...state,
    fillStyle: ser(state.fillStyle), strokeStyle: ser(state.strokeStyle) } });
  const ctx = {
    save: () => rec("save", []), restore: () => rec("restore", []),
    translate: (x, y) => rec("translate", [x, y]),
    fillRect: (x, y, w, h) => rec("fillRect", [x, y, w, h]),
    strokeRect: (x, y, w, h) => rec("strokeRect", [x, y, w, h]),
    beginPath: () => rec("beginPath", []),
    moveTo: (x, y) => rec("moveTo", [x, y]),
    lineTo: (x, y) => rec("lineTo", [x, y]),
    quadraticCurveTo: (a, b, c, d) => rec("quad", [a, b, c, d]),
    arcTo: (a, b, c, d, r) => rec("arcTo", [a, b, c, d, r]),
    arc: (x, y, r, s, e) => rec("arc", [x, y, r, s, e]),
    ellipse: (x, y, rx, ry) => rec("ellipse", [x, y, rx, ry]),
    closePath: () => rec("closePath", []),
    fill: () => rec("fill", []), stroke: () => rec("stroke", []),
    fillText: (t, x, y) => rec("fillText", [t, x, y]),
    strokeText: (t, x, y) => rec("strokeText", [t, x, y]),
    measureText: t => ({ width: String(t).length * 6.5 }),
    createLinearGradient: (a, b, c, d) => grad("linear", [a, b, c, d]),
    createRadialGradient: (a, b, c, d, e, f) => grad("radial", [a, b, c, d, e, f]),
  };
  for (const k of Object.keys(state)) {
    Object.defineProperty(ctx, k, { get: () => state[k], set: v => { state[k] = v; } });
  }
  return ctx;
}

function makeEl(id, ctx) {
  const el = {
    id, children: [], style: {}, disabled: false, textContent: "", _html: "",
    classList: { _s: new Set(id === "overlay" || id === "forecast" || id === "help" ? ["hidden"] : []),
      add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); },
      contains(c) { return this._s.has(c); } },
    addEventListener() {}, getContext: () => ctx,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 832, height: 576 }),
    prepend(child) { this.children.unshift(child); },
    appendChild(child) { this.children.push(child); },
    get lastChild() { return this.children[this.children.length - 1]; },
    remove() {},
  };
  Object.defineProperty(el, "innerHTML", {
    get: () => el._html,
    set: v => { el._html = v; if (v === "") el.children = []; },
  });
  return el;
}

function runShot(hash) {
  const ops = [];
  const ctx = makeCtx(ops);
  const els = {};
  const documentStub = {
    getElementById: id => (els[id] ||= makeEl(id, ctx)),
    createElement: () => makeEl("", ctx),
    addEventListener() {},
  };
  let rafCb = null;
  const sandbox = {
    document: documentStub,
    location: { hash: "#" + hash },
    performance: { now: () => 4000 },
    requestAnimationFrame: cb => { rafCb = cb; },
    setTimeout: () => 0, clearTimeout: () => {},
    window: {},
    console,
  };
  const fn = new Function(...Object.keys(sandbox), gameSrc);
  fn(...Object.values(sandbox));
  if (rafCb) rafCb(5200); // one frame at a fixed time
  const strip = html => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return {
    ops,
    hud: {
      round: els["round-label"]?.textContent || "Round 1",
      banner: els["phase-banner"]?.classList.contains("hidden") ? "" : strip(els["phase-banner"]?._html || ""),
      turnOrder: strip(els["turn-order"]?._html || ""),
      unit: strip(els["unit-body"]?._html || ""),
      forecast: els["forecast"]?.classList.contains("hidden") ? "" : strip(els["forecast-body"]?._html || ""),
      allyCount: els["ally-count"]?.textContent || "",
      foeCount: els["foe-count"]?.textContent || "",
      log: (els["log"]?.children || []).map(c => c.textContent),
      overlay: els["overlay"]?.classList.contains("hidden") ? null : {
        emoji: els["overlay-emoji"]?.textContent || "",
        title: els["overlay-title"]?.textContent || "",
        text: els["overlay-text"]?.textContent || "",
      },
    },
  };
}

const shots = { "1-move-range": "shot-move", "2-attack-forecast": "shot-attack",
  "3-bridge-clash": "shot-clash", "4-victory": "shot-victory" };
const out = {};
for (const [name, hash] of Object.entries(shots)) out[name] = runShot(hash);
writeFileSync(join(root, "tools/shot-ops.json"), JSON.stringify(out));
console.log("recorded", Object.keys(out).length, "shots");
