"use strict";
/* Lanternfall Tactics — an original turn-based tactics game.
   One map, speed-ordered turns, terrain, counterattacks and enemy AI.
   No network, no assets: everything is drawn with canvas shapes. */

const COLS = 13, ROWS = 9, TILE = 64;
const canvas = document.getElementById("board");
const ctx = canvas.getContext("2d");

// Seeded RNG so battles (and screenshots) are reproducible.
let seed = 20261214;
function rand() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
function randInt(a, b) { return a + Math.floor(rand() * (b - a + 1)); }

// Terrain: . plain  F forest  H hill  W water  R road  T fort  B bridge
const MAP = [
  "..F....W....F",
  ".F...H.W..F..",
  "....F..W...H.",
  "..R.RR.B.RR..",
  ".F.R.F.W.F.R.",
  "...R...W..R..",
  ".H.R.T.W.F...",
  "..F.R..W...F.",
  "....R..W..F..",
];
const TERRAIN = {
  ".": { name: "Meadow", cost: 1, def: 0 },
  "F": { name: "Pinewood", cost: 2, def: 2 },
  "H": { name: "Hill", cost: 2, def: 2 },
  "W": { name: "River", cost: 99, def: 0 },
  "R": { name: "Lantern road", cost: 1, def: 0 },
  "T": { name: "Old fort", cost: 1, def: 3, heal: 4 },
  "B": { name: "Bridge", cost: 1, def: 0 },
};
const tileAt = (x, y) => (x < 0 || y < 0 || x >= COLS || y >= ROWS) ? "W" : MAP[y][x];
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);

// id, name, class, side, x, y, hp, atk, def, move, range[min,max], speed, emoji, colour, ability text
const ROSTER = [
  ["aria", "Aria", "Lantern Blade", "ally", 1, 4, 26, 10, 4, 5, [1, 1], 9, "🗡️", "#57c7ff", "Steady blade — reliable in a counterattack duel."],
  ["bryn", "Bryn", "Sky Archer", "ally", 0, 2, 20, 9, 2, 5, [2, 3], 11, "🏹", "#7fe0a8", "Longbow: strikes from 2–3 tiles, cannot counter up close."],
  ["cinder", "Cinder", "Ember Mage", "ally", 0, 6, 19, 12, 1, 4, [1, 2], 7, "🔥", "#ffb35c", "Ember burst splashes enemies beside the target for half damage."],
  ["dove", "Dove", "Dawn Cleric", "ally", 1, 7, 21, 6, 3, 5, [1, 2], 8, "🕊️", "#ffe9b8", "Click a wounded ally in range to heal 10 HP instead of attacking."],
  ["elm", "Elm", "Bridge Lancer", "ally", 2, 3, 30, 9, 6, 6, [1, 1], 6, "🛡️", "#9db8ff", "A wall of a lancer — park Elm on the bridge or fort."],
  ["vex", "Vex", "Gloom Captain", "foe", 11, 4, 34, 12, 5, 5, [1, 1], 8, "👹", "#ff6b6b", "Boss of the raiders. Rout the band by felling Vex and the rest."],
  ["ska", "Ska", "Raider", "foe", 10, 2, 22, 9, 3, 5, [1, 1], 9, "🪓", "#ff8a7a", ""],
  ["moth", "Moth", "Hex Archer", "foe", 12, 1, 18, 9, 1, 5, [2, 3], 10, "🦇", "#c99aff", ""],
  ["grim", "Grim", "Brute", "foe", 10, 6, 32, 11, 4, 4, [1, 1], 5, "🐗", "#e0a37a", ""],
  ["pale", "Pale", "Hex Mage", "foe", 12, 7, 18, 11, 1, 4, [1, 2], 7, "🌙", "#8ad6ff", ""],
  ["rook", "Rook", "Raider", "foe", 9, 4, 22, 9, 3, 6, [1, 1], 10, "🐺", "#ffb3b3", ""],
];

let units = [], queue = [], active = null, round = 1;
let phase = "title"; // title | select | moved | anim | over
let moveTiles = new Map(), targets = [], healTargets = [];
let hover = null, cursor = { x: 1, y: 4 }, undoState = null;
let particles = [], floaters = [], shake = 0, time0 = performance.now();
let soundOn = true, audioCtx = null;
const key = (x, y) => x + "," + y;
const unitAt = (x, y) => units.find(u => u.hp > 0 && u.x === x && u.y === y);
const alive = side => units.filter(u => u.hp > 0 && u.side === side);

function reset() {
  seed = 20261214;
  units = ROSTER.map(r => ({
    id: r[0], name: r[1], cls: r[2], side: r[3], x: r[4], y: r[5],
    hp: r[6], maxHp: r[6], atk: r[7], def: r[8], move: r[9],
    range: r[10], spd: r[11], emoji: r[12], color: r[13], ability: r[14],
    px: r[4] * TILE, py: r[5] * TILE, flash: 0, acted: false,
  }));
  round = 1; queue = []; active = null; phase = "select";
  moveTiles.clear(); targets = []; healTargets = []; undoState = null;
  document.getElementById("log").innerHTML = "";
  log("🌙 Dusk settles. The raiders come for the lanterns!");
  startRound();
}

function startRound() {
  // Fort healing at the top of each round.
  for (const u of units) {
    const t = TERRAIN[tileAt(u.x, u.y)];
    if (u.hp > 0 && t.heal && u.hp < u.maxHp) {
      u.hp = Math.min(u.maxHp, u.hp + t.heal);
      floater(u, "+" + t.heal, "#9fe8a9");
    }
    u.acted = false;
  }
  queue = units.filter(u => u.hp > 0).sort((a, b) => b.spd - a.spd || a.name.localeCompare(b.name));
  document.getElementById("round-label").textContent = "Round " + round;
  nextTurn();
}

function nextTurn() {
  moveTiles.clear(); targets = []; healTargets = []; undoState = null;
  if (checkEnd()) return;
  active = queue.find(u => u.hp > 0 && !u.acted) || null;
  if (!active) { round++; banner("Round " + round, "The lanterns still burn"); startRound(); return; }
  cursor = { x: active.x, y: active.y };
  showUnit(active); renderTurnOrder(); updatePanel();
  if (active.side === "foe") {
    phase = "anim";
    banner("Enemy turn", active.name + " the " + active.cls);
    setTimeout(() => enemyAct(active), 650);
  } else {
    phase = "select";
    computeMoves(active);
    banner(active.name + "'s turn", active.cls + " — click a blue tile, or attack a red target");
    log("▶ " + active.name + " (" + active.cls + ") to act.");
  }
  updateButtons();
}

function endTurn() {
  if (active) active.acted = true;
  phase = "anim";
  setTimeout(nextTurn, 260);
}

function computeMoves(u) {
  moveTiles = new Map([[key(u.x, u.y), 0]]);
  const frontier = [[u.x, u.y, 0]];
  while (frontier.length) {
    const [x, y, c] = frontier.shift();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= COLS || ny >= ROWS) continue;
      const cost = TERRAIN[tileAt(nx, ny)].cost;
      if (cost > 50) continue;
      const occ = unitAt(nx, ny);
      if (occ && occ !== u) continue;
      const nc = c + cost;
      if (nc > u.move) continue;
      if (!moveTiles.has(key(nx, ny)) || moveTiles.get(key(nx, ny)) > nc) {
        moveTiles.set(key(nx, ny), nc);
        frontier.push([nx, ny, nc]);
      }
    }
  }
  refreshTargets(u);
}

function refreshTargets(u) {
  targets = units.filter(v => v.hp > 0 && v.side !== u.side &&
    dist(u, v) >= u.range[0] && dist(u, v) <= u.range[1]);
  healTargets = u.id === "dove"
    ? units.filter(v => v.hp > 0 && v.side === u.side && v !== u && v.hp < v.maxHp &&
        dist(u, v) >= 1 && dist(u, v) <= 2)
    : [];
}

function damageRoll(att, def) {
  const terrainDef = TERRAIN[tileAt(def.x, def.y)].def;
  const crit = rand() < 0.1;
  let dmg = Math.max(1, att.atk - def.def - terrainDef + randInt(-1, 2));
  if (crit) dmg = Math.round(dmg * 1.5);
  return { dmg, crit };
}
function forecast(att, def) {
  const terrainDef = TERRAIN[tileAt(def.x, def.y)].def;
  const lo = Math.max(1, att.atk - def.def - terrainDef - 1);
  const hi = Math.max(1, att.atk - def.def - terrainDef + 2);
  const canCounter = dist(att, def) >= def.range[0] && dist(att, def) <= def.range[1];
  const cLo = canCounter ? Math.max(1, Math.floor((def.atk - att.def - TERRAIN[tileAt(att.x, att.y)].def - 1) / 2)) : 0;
  const cHi = canCounter ? Math.max(1, Math.floor((def.atk - att.def - TERRAIN[tileAt(att.x, att.y)].def + 2) / 2)) : 0;
  return { lo, hi, canCounter, cLo, cHi };
}

async function attack(att, def) {
  phase = "anim"; updateButtons();
  await lunge(att, def);
  const { dmg, crit } = damageRoll(att, def);
  def.hp -= dmg; def.flash = 1; shake = crit ? 7 : 3.5;
  burst(def, crit ? "#ffd23e" : "#ff8a5c", crit ? 26 : 15);
  floater(def, (crit ? "CRIT " : "") + "-" + dmg, crit ? "#ffd23e" : "#ffb3b3");
  sfx(crit ? "crit" : "hit");
  log("💥 " + att.name + " hits " + def.name + " for " + dmg + (crit ? " (critical!)" : "") + ".");
  // Mage splash
  if (att.id === "cinder" || att.id === "pale") {
    for (const v of units.filter(v => v.hp > 0 && v.side === def.side && v !== def && dist(v, def) === 1)) {
      const splash = Math.max(1, Math.floor(dmg / 2));
      v.hp -= splash; v.flash = 1;
      floater(v, "-" + splash, "#ffb35c"); burst(v, "#ffb35c", 8);
      log("🔥 Ember splash singes " + v.name + " for " + splash + ".");
    }
  }
  await wait(420);
  for (const u of units) if (u.hp <= 0 && !u.deadLogged) {
    u.deadLogged = true; burst(u, "#cfc4ff", 30);
    log((u.side === "ally" ? "🕯️ " : "💀 ") + u.name + " has fallen!");
  }
  if (checkEnd()) return;
  // Counterattack
  if (def.hp > 0 && dist(att, def) >= def.range[0] && dist(att, def) <= def.range[1]) {
    await lunge(def, att);
    const roll = damageRoll(def, att);
    const dmg2 = Math.max(1, Math.floor(roll.dmg / 2));
    att.hp -= dmg2; att.flash = 1; shake = 3;
    floater(att, "-" + dmg2, "#ffb3b3"); burst(att, "#ff8a5c", 12); sfx("hit");
    log("↩️ " + def.name + " counters " + att.name + " for " + dmg2 + ".");
    await wait(420);
    if (att.hp <= 0 && !att.deadLogged) {
      att.deadLogged = true; burst(att, "#cfc4ff", 30);
      log((att.side === "ally" ? "🕯️ " : "💀 ") + att.name + " has fallen!");
    }
  }
  renderTurnOrder(); updatePanel(); showUnit(active);
  if (!checkEnd()) endTurn();
}

async function heal(att, ally) {
  phase = "anim"; updateButtons();
  const amount = Math.min(10, ally.maxHp - ally.hp);
  ally.hp += amount;
  floater(ally, "+" + amount, "#9fe8a9"); burst(ally, "#9fe8a9", 18); sfx("heal");
  log("🕊️ Dove mends " + ally.name + " for " + amount + " HP.");
  await wait(480);
  renderTurnOrder(); updatePanel(); showUnit(active);
  endTurn();
}

// ---------- Enemy AI ----------
async function enemyAct(u) {
  if (u.hp <= 0) { endTurn(); return; }
  computeMoves(u);
  let best = null;
  for (const [k] of moveTiles) {
    const [x, y] = k.split(",").map(Number);
    for (const v of alive("ally")) {
      const d = Math.abs(x - v.x) + Math.abs(y - v.y);
      if (d < u.range[0] || d > u.range[1]) continue;
      const ghost = { ...u, x, y };
      const f = forecast(ghost, v);
      let score = (f.lo + f.hi) / 2 + (f.hi >= v.hp ? 30 : 0) + (v.id === "dove" ? 4 : 0);
      if (f.canCounter) score -= (f.cLo + f.cHi) / 3;
      score += TERRAIN[tileAt(x, y)].def * 1.5 - moveTiles.get(k) * 0.1;
      if (!best || score > best.score) best = { x, y, target: v, score };
    }
  }
  if (best) {
    await moveUnit(u, best.x, best.y);
    refreshTargets(u);
    if (best.target.hp > 0) { await attack(u, best.target); return; }
    endTurn(); return;
  }
  // No shot: advance toward the nearest lantern-keeper, preferring cover.
  let bestTile = { x: u.x, y: u.y }, bestScore = -1e9;
  for (const [k, c] of moveTiles) {
    const [x, y] = k.split(",").map(Number);
    const nearest = Math.min(...alive("ally").map(v => Math.abs(x - v.x) + Math.abs(y - v.y)));
    const score = -nearest * 3 + TERRAIN[tileAt(x, y)].def * 2 - c * 0.2;
    if (score > bestScore) { bestScore = score; bestTile = { x, y }; }
  }
  await moveUnit(u, bestTile.x, bestTile.y);
  log("🌑 " + u.name + " prowls closer through the dusk.");
  endTurn();
}

function moveUnit(u, x, y) {
  return new Promise(resolve => {
    const sx = u.px, sy = u.py, tx = x * TILE, ty = y * TILE;
    const t0 = performance.now(), dur = 130 + 90 * (Math.abs(x - u.x) + Math.abs(y - u.y));
    u.x = x; u.y = y; sfx("step");
    (function step(t) {
      const p = Math.min(1, (t - t0) / dur);
      const e = 1 - Math.pow(1 - p, 2);
      u.px = sx + (tx - sx) * e;
      u.py = sy + (ty - sy) * e - Math.sin(p * Math.PI) * 7;
      if (p < 1) requestAnimationFrame(step);
      else { u.px = tx; u.py = ty; resolve(); }
    })(t0);
  });
}
function lunge(att, def) {
  return new Promise(resolve => {
    const sx = att.px, sy = att.py;
    const dx = Math.sign(def.x - att.x) * 15, dy = Math.sign(def.y - att.y) * 15;
    const t0 = performance.now();
    (function step(t) {
      const p = Math.min(1, (t - t0) / 300);
      const e = Math.sin(p * Math.PI);
      att.px = sx + dx * e; att.py = sy + dy * e;
      if (p < 1) requestAnimationFrame(step);
      else { att.px = sx; att.py = sy; resolve(); }
    })(t0);
  });
}
const wait = ms => new Promise(r => setTimeout(r, ms));

function checkEnd() {
  const allies = alive("ally").length, foes = alive("foe").length;
  updatePanel();
  if (foes > 0 && allies > 0) return false;
  phase = "over";
  const win = foes === 0;
  showOverlay(win ? "🏮" : "🌑",
    win ? "Dawn breaks — victory!" : "The bridge goes dark…",
    win
      ? "Every raider is routed and the lanterns still burn. You won in " + round + " rounds with " +
        allies + " lantern-keeper" + (allies === 1 ? "" : "s") + " standing."
      : "The last lantern-keeper has fallen in round " + round + ". Regroup and try another formation.",
    "Play again");
  sfx(win ? "win" : "lose");
  return true;
}

// ---------- Input ----------
canvas.addEventListener("mousemove", e => {
  const r = canvas.getBoundingClientRect();
  hover = { x: Math.floor((e.clientX - r.left) * COLS / r.width),
            y: Math.floor((e.clientY - r.top) * ROWS / r.height) };
  updateForecast();
});
canvas.addEventListener("mouseleave", () => { hover = null; updateForecast(); });
canvas.addEventListener("click", e => {
  const r = canvas.getBoundingClientRect();
  const x = Math.floor((e.clientX - r.left) * COLS / r.width);
  const y = Math.floor((e.clientY - r.top) * ROWS / r.height);
  cursor = { x, y };
  handleTile(x, y);
});

async function handleTile(x, y) {
  if (!active || active.side !== "ally") return;
  if (phase !== "select" && phase !== "moved") return;
  const clicked = unitAt(x, y);
  if (clicked && targets.includes(clicked)) { await attack(active, clicked); return; }
  if (clicked && healTargets.includes(clicked)) { await heal(active, clicked); return; }
  if (phase === "select" && moveTiles.has(key(x, y)) && !(x === active.x && y === active.y)) {
    undoState = { x: active.x, y: active.y };
    phase = "anim"; updateButtons();
    await moveUnit(active, x, y);
    phase = "moved";
    refreshTargets(active);
    log("👣 " + active.name + " moves to " + TERRAIN[tileAt(x, y)].name.toLowerCase() +
        (targets.length ? " — target in range!" : "."));
    updateButtons(); updateForecast();
    return;
  }
  if (clicked) showUnit(clicked);
}

document.addEventListener("keydown", e => {
  if (phase === "title" || phase === "over") return;
  const moves = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
  if (moves[e.key]) {
    cursor.x = Math.max(0, Math.min(COLS - 1, cursor.x + moves[e.key][0]));
    cursor.y = Math.max(0, Math.min(ROWS - 1, cursor.y + moves[e.key][1]));
    hover = { ...cursor }; updateForecast(); e.preventDefault();
  } else if (e.key === "Enter") { handleTile(cursor.x, cursor.y); }
  else if (e.key === "Escape") { undoMove(); }
  else if (e.key === " ") { e.preventDefault(); doWait(); }
});

function doWait() {
  if (!active || active.side !== "ally" || (phase !== "select" && phase !== "moved")) return;
  log("⏳ " + active.name + " waits, lantern raised.");
  endTurn();
}
function undoMove() {
  if (!undoState || phase !== "moved") return;
  active.x = undoState.x; active.y = undoState.y;
  active.px = active.x * TILE; active.py = active.y * TILE;
  undoState = null; phase = "select";
  computeMoves(active); updateButtons(); updateForecast();
}
document.getElementById("btn-wait").onclick = doWait;
document.getElementById("btn-undo").onclick = undoMove;
document.getElementById("btn-restart").onclick = () => { hideOverlay(); reset(); };
document.getElementById("btn-help").onclick = () =>
  document.getElementById("help").classList.remove("hidden");
document.getElementById("help-close").onclick = () =>
  document.getElementById("help").classList.add("hidden");
document.getElementById("btn-sound").onclick = e => {
  soundOn = !soundOn; e.target.textContent = soundOn ? "🔊" : "🔇";
};

// ---------- Panel / HUD ----------
const $ = id => document.getElementById(id);
function log(msg) {
  const li = document.createElement("li");
  li.textContent = msg;
  const list = $("log");
  list.prepend(li);
  while (list.children.length > 7) list.lastChild.remove();
}
let bannerTimer = null;
function banner(title, sub) {
  const b = $("phase-banner");
  b.innerHTML = title + (sub ? "<small>" + sub + "</small>" : "");
  b.classList.remove("hidden");
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => b.classList.add("hidden"), 1250);
}
function showOverlay(emoji, title, text, btn) {
  $("overlay-emoji").textContent = emoji;
  $("overlay-title").textContent = title;
  $("overlay-text").textContent = text;
  $("overlay-btn").textContent = btn;
  $("overlay").classList.remove("hidden");
}
function hideOverlay() { $("overlay").classList.add("hidden"); }
$("overlay-btn").onclick = () => { hideOverlay(); reset(); };

function renderTurnOrder() {
  const order = units.filter(u => u.hp > 0)
    .sort((a, b) => b.spd - a.spd || a.name.localeCompare(b.name));
  $("turn-order").innerHTML = order.map(u =>
    '<span class="chip ' + u.side + (u === active ? " active" : "") + (u.acted ? " done" : "") + '">' +
    '<span class="face" style="background:' + u.color + '33">' + u.emoji + "</span>" +
    u.name + "</span>").join("");
}
function showUnit(u) {
  if (!u) return;
  const pct = Math.max(0, u.hp / u.maxHp * 100);
  const barColor = pct > 50 ? "#7fe08a" : pct > 25 ? "#f5b942" : "#ff6b6b";
  $("unit-body").innerHTML =
    '<div class="unit-head"><div class="unit-face" style="background:' + u.color + '2e;border-color:' + u.color + '">' + u.emoji + "</div>" +
    '<div><div class="unit-name">' + u.name + '</div><div class="unit-class">' + u.cls +
    " · " + (u.side === "ally" ? "Lantern-keepers" : "Gloom raiders") + " · on " +
    TERRAIN[tileAt(u.x, u.y)].name + "</div></div></div>" +
    '<div class="hpbar"><div class="hpfill" style="width:' + pct + "%;background:" + barColor + '"></div></div>' +
    '<div class="hptext">HP ' + Math.max(0, u.hp) + " / " + u.maxHp + "</div>" +
    '<div class="stat-grid">' +
    [["⚔️ " + u.atk, "ATTACK"], ["🛡️ " + u.def, "DEFENCE"], ["👣 " + u.move, "MOVE"],
     ["🎯 " + (u.range[0] === u.range[1] ? u.range[0] : u.range[0] + "–" + u.range[1]), "RANGE"]]
      .map(s => '<div class="stat"><b>' + s[0] + "</b><span>" + s[1] + "</span></div>").join("") +
    "</div>" + (u.ability ? '<p class="ability">✨ ' + u.ability + "</p>" : "");
}
function updatePanel() {
  $("ally-count").textContent = alive("ally").length + " / 5";
  $("foe-count").textContent = alive("foe").length + " / 6";
}
function updateButtons() {
  const mine = active && active.side === "ally" && (phase === "select" || phase === "moved");
  $("btn-wait").disabled = !mine;
  $("btn-undo").disabled = !(mine && undoState && phase === "moved");
}
function updateForecast() {
  const box = $("forecast");
  if (!active || active.side !== "ally" || !hover || (phase !== "select" && phase !== "moved")) {
    box.classList.add("hidden"); return;
  }
  const t = unitAt(hover.x, hover.y);
  if (t && targets.includes(t)) {
    const f = forecast(active, t);
    box.classList.remove("hidden");
    $("forecast-body").innerHTML =
      active.emoji + " <b>" + active.name + "</b> → " + t.emoji + " <b>" + t.name + "</b><br>" +
      '<span class="big">' + f.lo + "–" + f.hi + " damage</span> " +
      (f.hi >= t.hp ? '<span class="kill">may fell them!</span>' : '<span class="safe">they survive</span>') +
      "<br>" + (f.canCounter
        ? "↩️ Counter: " + f.cLo + "–" + f.cHi + " damage back"
        : "↩️ No counterattack from this range") +
      "<br><span class='muted'>10% critical chance (×1.5)</span>";
  } else if (t && healTargets.includes(t)) {
    box.classList.remove("hidden");
    $("forecast-body").innerHTML =
      "🕊️ <b>Dove</b> → " + t.emoji + " <b>" + t.name + "</b><br>" +
      '<span class="big">Heal ' + Math.min(10, t.maxHp - t.hp) + " HP</span>";
  } else {
    box.classList.add("hidden");
    if (t) showUnit(t); else if (active) showUnit(active);
  }
}

// ---------- Effects & sound ----------
function burst(u, color, n) {
  for (let i = 0; i < n; i++) {
    particles.push({
      x: u.px + TILE / 2, y: u.py + TILE / 2,
      vx: (rand() - 0.5) * 4.4, vy: -rand() * 3.6 - 0.6,
      life: 1, color, r: 2 + rand() * 3.4,
    });
  }
}
function floater(u, text, color) {
  floaters.push({ x: u.px + TILE / 2, y: u.py + 6, text, color, life: 1 });
}
function sfx(kind) {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const notes = { hit: [180, 90], crit: [520, 180], heal: [523, 784], step: [240, 200],
                    win: [523, 659, 784, 1047], lose: [392, 330, 262] }[kind] || [300];
    notes.forEach((f, i) => {
      const o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.type = kind === "hit" || kind === "crit" ? "sawtooth" : "sine";
      o.frequency.value = f;
      g.gain.setValueAtTime(0.12, audioCtx.currentTime + i * 0.11);
      g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + i * 0.11 + 0.22);
      o.connect(g).connect(audioCtx.destination);
      o.start(audioCtx.currentTime + i * 0.11);
      o.stop(audioCtx.currentTime + i * 0.11 + 0.24);
    });
  } catch (e) { /* sound is optional */ }
}

// ---------- Rendering ----------
function draw(now) {
  const t = (now - time0) / 1000;
  ctx.save();
  if (shake > 0.2) {
    ctx.translate((rand() - 0.5) * shake, (rand() - 0.5) * shake);
    shake *= 0.86;
  }
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) drawTile(x, y, t);
  drawHighlights(t);
  const sorted = units.filter(u => u.hp > 0).sort((a, b) => a.py - b.py);
  for (const u of sorted) drawUnit(u, t);
  drawParticles();
  drawFloaters();
  // Dusk vignette + lantern glow
  const grad = ctx.createRadialGradient(416, 288, 240, 416, 288, 620);
  grad.addColorStop(0, "rgba(20,12,40,0)");
  grad.addColorStop(1, "rgba(14,8,32,0.42)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, COLS * TILE, ROWS * TILE);
  ctx.restore();
  requestAnimationFrame(draw);
}

function drawTile(x, y, t) {
  const px = x * TILE, py = y * TILE, kind = tileAt(x, y);
  const checker = (x + y) % 2 === 0;
  if (kind === "W") {
    const g = ctx.createLinearGradient(px, py, px, py + TILE);
    g.addColorStop(0, "#1d4e6e"); g.addColorStop(1, "#143a58");
    ctx.fillStyle = g; ctx.fillRect(px, py, TILE, TILE);
    ctx.strokeStyle = "rgba(150,220,255,0.5)"; ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      const wy = py + 14 + i * 18 + Math.sin(t * 1.6 + x * 1.3 + i * 2) * 2.5;
      ctx.beginPath();
      ctx.moveTo(px + 8, wy);
      ctx.quadraticCurveTo(px + 22, wy - 5, px + 36, wy);
      ctx.quadraticCurveTo(px + 48, wy + 5, px + 57, wy);
      ctx.stroke();
    }
    return;
  }
  ctx.fillStyle = checker ? "#3f6b46" : "#38603f";
  if (kind === "H") ctx.fillStyle = checker ? "#7a6a4a" : "#6f6043";
  if (kind === "R" || kind === "B") ctx.fillStyle = checker ? "#8a7355" : "#7d684c";
  if (kind === "T") ctx.fillStyle = "#6d6a7d";
  ctx.fillRect(px, py, TILE, TILE);
  // deterministic speckle
  ctx.fillStyle = "rgba(255,255,230,0.10)";
  for (let i = 0; i < 4; i++) {
    const sx = px + ((x * 37 + y * 17 + i * 23) % 54) + 5;
    const sy = py + ((x * 13 + y * 41 + i * 19) % 54) + 5;
    ctx.fillRect(sx, sy, 3, 3);
  }
  if (kind === "R" || kind === "B") {
    ctx.strokeStyle = "rgba(60,44,26,0.55)"; ctx.lineWidth = 2;
    ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8);
    if (kind === "B") {
      ctx.fillStyle = "#5d4630";
      ctx.fillRect(px, py + 6, TILE, 7); ctx.fillRect(px, py + TILE - 13, TILE, 7);
    }
  }
  if (kind === "F") {
    drawTree(px + 20, py + 44, 1); drawTree(px + 44, py + 48, 0.8); drawTree(px + 33, py + 30, 0.66);
  }
  if (kind === "H") {
    ctx.fillStyle = "#94835f";
    ctx.beginPath();
    ctx.moveTo(px + 8, py + 52); ctx.lineTo(px + 32, py + 14); ctx.lineTo(px + 56, py + 52);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = "#e8e2d2";
    ctx.beginPath();
    ctx.moveTo(px + 25, py + 25); ctx.lineTo(px + 32, py + 14); ctx.lineTo(px + 39, py + 25);
    ctx.lineTo(px + 32, py + 21); ctx.closePath(); ctx.fill();
  }
  if (kind === "T") {
    ctx.fillStyle = "#8b87a0"; ctx.fillRect(px + 9, py + 16, 46, 40);
    ctx.fillStyle = "#a49fb8";
    for (let i = 0; i < 4; i++) ctx.fillRect(px + 9 + i * 13, py + 8, 8, 12);
    ctx.fillStyle = "#3c3850"; ctx.fillRect(px + 26, py + 34, 12, 22);
    ctx.font = "17px serif"; ctx.textAlign = "center";
    ctx.fillText("🏮", px + 32, py + 30);
  }
  // Lanterns along the road
  if (kind === "R" && (x + y) % 3 === 0) {
    const flicker = 0.75 + Math.sin(t * 5 + x * 2.1 + y) * 0.18;
    const glow = ctx.createRadialGradient(px + 52, py + 14, 2, px + 52, py + 14, 34);
    glow.addColorStop(0, "rgba(255,196,86," + 0.55 * flicker + ")");
    glow.addColorStop(1, "rgba(255,196,86,0)");
    ctx.fillStyle = glow; ctx.fillRect(px + 16, py - 22, 72, 72);
    ctx.font = "15px serif"; ctx.textAlign = "center";
    ctx.fillText("🏮", px + 52, py + 19);
  }
  ctx.strokeStyle = "rgba(10,20,14,0.35)"; ctx.lineWidth = 1;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
}
function drawTree(cx, baseY, s) {
  ctx.fillStyle = "#4a3520";
  ctx.fillRect(cx - 2.5 * s, baseY - 8 * s, 5 * s, 9 * s);
  const greens = ["#1e4d33", "#276544", "#2f7a50"];
  for (let i = 0; i < 3; i++) {
    const w = (30 - i * 7) * s, top = baseY - (16 + i * 13) * s;
    ctx.fillStyle = greens[i];
    ctx.beginPath();
    ctx.moveTo(cx - w / 2, top + 16 * s); ctx.lineTo(cx, top); ctx.lineTo(cx + w / 2, top + 16 * s);
    ctx.closePath(); ctx.fill();
  }
}

function drawHighlights(t) {
  if (!active || active.side !== "ally" || (phase !== "select" && phase !== "moved")) {
    drawCursor(t); return;
  }
  if (phase === "select") {
    for (const [k] of moveTiles) {
      const [x, y] = k.split(",").map(Number);
      if (x === active.x && y === active.y) continue;
      ctx.fillStyle = "rgba(87,199,255,0.34)";
      roundRect(x * TILE + 3, y * TILE + 3, TILE - 6, TILE - 6, 9); ctx.fill();
      ctx.strokeStyle = "rgba(160,225,255,0.75)"; ctx.lineWidth = 1.6;
      roundRect(x * TILE + 3, y * TILE + 3, TILE - 6, TILE - 6, 9); ctx.stroke();
    }
  }
  const pulse = 0.65 + Math.sin(t * 5) * 0.3;
  for (const v of targets) {
    ctx.strokeStyle = "rgba(255,80,80," + pulse + ")"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(v.px + 32, v.py + 34, 27, 0, Math.PI * 2); ctx.stroke();
    ctx.font = "bold 15px sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = "#ffd2d2";
    ctx.fillText("⚔", v.px + 32, v.py + 8);
  }
  for (const v of healTargets) {
    ctx.strokeStyle = "rgba(110,255,150," + pulse + ")"; ctx.lineWidth = 3.4;
    ctx.beginPath(); ctx.arc(v.px + 32, v.py + 34, 27, 0, Math.PI * 2); ctx.stroke();
    ctx.font = "bold 16px sans-serif"; ctx.textAlign = "center";
    ctx.fillStyle = "#c9ffd6";
    ctx.fillText("✚", v.px + 32, v.py + 9);
  }
  drawCursor(t);
}
function drawCursor(t) {
  if (!hover && !cursor) return;
  const c = hover || cursor;
  ctx.strokeStyle = "rgba(255,233,184," + (0.55 + Math.sin(t * 4) * 0.25) + ")";
  ctx.lineWidth = 2.6;
  roundRect(c.x * TILE + 2, c.y * TILE + 2, TILE - 4, TILE - 4, 8); ctx.stroke();
}
function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function drawUnit(u, t) {
  const cx = u.px + 32, bob = Math.sin(t * 2.6 + u.x * 1.7 + u.y) * 1.8;
  const baseY = u.py + 56;
  // shadow
  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.beginPath(); ctx.ellipse(cx, baseY, 19, 6, 0, 0, Math.PI * 2); ctx.fill();
  // team ring
  ctx.strokeStyle = u.side === "ally" ? "rgba(87,199,255,0.95)" : "rgba(255,107,107,0.95)";
  ctx.lineWidth = u === active ? 3.6 : 2.2;
  ctx.beginPath(); ctx.ellipse(cx, baseY, 21, 7.5, 0, 0, Math.PI * 2); ctx.stroke();
  if (u === active) {
    const glow = ctx.createRadialGradient(cx, u.py + 30, 4, cx, u.py + 30, 46);
    glow.addColorStop(0, "rgba(245,185,66,0.5)"); glow.addColorStop(1, "rgba(245,185,66,0)");
    ctx.fillStyle = glow; ctx.fillRect(cx - 48, u.py - 18, 96, 96);
    ctx.font = "bold 15px sans-serif"; ctx.textAlign = "center"; ctx.fillStyle = "#ffd98a";
    ctx.fillText("▼", cx, u.py - 3 + Math.sin(t * 5) * 2.5);
  }
  const bodyY = u.py + 34 + bob;
  // cloak / body
  ctx.fillStyle = u.flash > 0 ? "#ffffff" : shade(u.color, -38);
  ctx.beginPath();
  ctx.moveTo(cx - 15, baseY - 2);
  ctx.quadraticCurveTo(cx - 17, bodyY - 8, cx - 8, bodyY - 14);
  ctx.lineTo(cx + 8, bodyY - 14);
  ctx.quadraticCurveTo(cx + 17, bodyY - 8, cx + 15, baseY - 2);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.35)"; ctx.lineWidth = 1.4; ctx.stroke();
  // sash
  ctx.fillStyle = u.color;
  ctx.fillRect(cx - 11, bodyY + 2, 22, 5);
  // head
  ctx.fillStyle = u.flash > 0 ? "#ffffff" : "#f2c99b";
  ctx.beginPath(); ctx.arc(cx, bodyY - 21, 10.5, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(0,0,0,0.3)"; ctx.stroke();
  // hood / helm arc in unit colour
  ctx.fillStyle = u.flash > 0 ? "#ffffff" : u.color;
  ctx.beginPath(); ctx.arc(cx, bodyY - 22, 11.5, Math.PI * 1.02, Math.PI * 1.98); ctx.fill();
  if (u.id === "vex") { // boss horns
    ctx.strokeStyle = "#ffd98a"; ctx.lineWidth = 3.4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(cx - 9, bodyY - 29); ctx.quadraticCurveTo(cx - 17, bodyY - 38, cx - 13, bodyY - 44); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(cx + 9, bodyY - 29); ctx.quadraticCurveTo(cx + 17, bodyY - 38, cx + 13, bodyY - 44); ctx.stroke();
  }
  // weapon emoji badge
  ctx.font = "19px serif"; ctx.textAlign = "center";
  ctx.fillText(u.emoji, cx + 17, bodyY + 8 + bob * 0.4);
  if (u.flash > 0) u.flash = Math.max(0, u.flash - 0.06);
  // name + HP
  ctx.font = "bold 11px sans-serif"; ctx.textAlign = "center";
  ctx.fillStyle = "rgba(0,0,0,0.55)";
  const w = ctx.measureText(u.name).width + 10;
  roundRect(cx - w / 2, u.py + 1, w, 14, 7); ctx.fill();
  ctx.fillStyle = "#fff6e0";
  ctx.fillText(u.name, cx, u.py + 11.5);
  const pct = Math.max(0, u.hp / u.maxHp);
  ctx.fillStyle = "rgba(0,0,0,0.6)";
  roundRect(cx - 19, baseY + 3, 38, 6, 3); ctx.fill();
  ctx.fillStyle = pct > 0.5 ? "#7fe08a" : pct > 0.25 ? "#f5b942" : "#ff6b6b";
  if (pct > 0) { roundRect(cx - 18, baseY + 4, 36 * pct, 4, 2); ctx.fill(); }
}
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, (n >> 16) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return "rgb(" + r + "," + g + "," + b + ")";
}
function drawParticles() {
  particles = particles.filter(p => p.life > 0);
  for (const p of particles) {
    p.x += p.vx; p.y += p.vy; p.vy += 0.14; p.life -= 0.028;
    ctx.globalAlpha = Math.max(0, p.life);
    ctx.fillStyle = p.color;
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}
function drawFloaters() {
  floaters = floaters.filter(f => f.life > 0);
  ctx.textAlign = "center";
  for (const f of floaters) {
    f.y -= 0.85; f.life -= 0.016;
    ctx.globalAlpha = Math.max(0, Math.min(1, f.life * 1.6));
    ctx.font = "900 21px sans-serif";
    ctx.lineWidth = 4; ctx.strokeStyle = "rgba(20,10,30,0.85)";
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y);
  }
  ctx.globalAlpha = 1;
}

// ---------- Boot & screenshot staging ----------
// #shot-move / #shot-attack / #shot-clash / #shot-victory stage real
// game states so screenshots are genuine renders of this code.
function stageShot(name) {
  hideOverlay(); reset();
  const byId = id => units.find(u => u.id === id);
  const place = (u, x, y, hp) => { u.x = x; u.y = y; u.px = x * TILE; u.py = y * TILE; if (hp) u.hp = hp; };
  if (name === "shot-move") {
    // Bryn the archer to act, full move range shown
    queue.forEach(u => { u.acted = u.spd > byId("bryn").spd; });
    active = byId("bryn"); phase = "select";
    computeMoves(active); hover = { x: 3, y: 2 };
    banner("Bryn's turn", "Sky Archer — blue tiles are her move range");
  } else if (name === "shot-attack") {
    place(byId("aria"), 8, 4); place(byId("rook"), 9, 4, 15);
    place(byId("elm"), 7, 3); place(byId("ska"), 10, 3, 18);
    queue.forEach(u => { u.acted = u.spd > byId("aria").spd; });
    active = byId("aria"); phase = "moved";
    refreshTargets(active); hover = { x: 9, y: 4 };
    banner("Aria strikes!", "Red ring = target · forecast on the right");
  } else if (name === "shot-clash") {
    place(byId("cinder"), 6, 4); place(byId("grim"), 8, 4, 21);
    place(byId("aria"), 8, 3, 19); place(byId("vex"), 10, 4, 27);
    place(byId("dove"), 5, 5, 14); place(byId("elm"), 7, 5, 24);
    round = 3; $("round-label").textContent = "Round 3";
    queue.forEach(u => { u.acted = u.spd > byId("cinder").spd; });
    active = byId("cinder"); phase = "select";
    computeMoves(active); hover = { x: 8, y: 4 };
    floater(byId("grim"), "-11", "#ffb35c");
    floater(byId("aria"), "-7", "#ffb3b3");
    burst(byId("grim"), "#ffb35c", 22);
    log("🔥 Cinder's ember burst splashes Grim and Vex!");
    log("💥 Aria hits Rook for 8.");
    banner("Round 3", "The bridge fight is on");
  } else if (name === "shot-victory") {
    for (const u of units) if (u.side === "foe") { u.hp = 0; u.deadLogged = true; }
    place(byId("aria"), 7, 4, 18); place(byId("elm"), 8, 3, 22);
    place(byId("bryn"), 6, 2, 20); place(byId("dove"), 6, 5, 21);
    place(byId("cinder"), 5, 4, 12);
    round = 6; phase = "over"; active = null;
    document.getElementById("round-label").textContent = "Round 6";
    log("💀 Vex, Gloom Captain, has fallen!");
    showOverlay("🏮", "Dawn breaks — victory!",
      "Every raider is routed and the lanterns still burn. You won in 6 rounds with 5 lantern-keepers standing.",
      "Play again");
  }
  renderTurnOrder(); updatePanel(); updateButtons(); updateForecast();
  if (active) showUnit(active);
  // Screenshots should show the board, not the transient turn banner.
  document.getElementById("phase-banner").classList.add("hidden");
}

const shot = location.hash.replace("#", "");
if (shot.startsWith("shot-")) {
  stageShot(shot);
} else {
  // Title state: board visible behind the welcome card.
  units = ROSTER.map(r => ({
    id: r[0], name: r[1], cls: r[2], side: r[3], x: r[4], y: r[5],
    hp: r[6], maxHp: r[6], atk: r[7], def: r[8], move: r[9], range: r[10],
    spd: r[11], emoji: r[12], color: r[13], ability: r[14],
    px: r[4] * TILE, py: r[5] * TILE, flash: 0, acted: false,
  }));
  renderTurnOrder(); updatePanel();
  showOverlay("🏮", "Lanternfall Tactics",
    "Raiders are coming down the river road to snuff the bridge lanterns. " +
    "Command five lantern-keepers in speed order — move on blue tiles, strike red targets, " +
    "use pinewood, hills and the old fort, and rout the Gloom Captain before dawn.",
    "Begin the battle");
}
requestAnimationFrame(draw);
