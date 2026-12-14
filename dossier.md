# Dossier — Lanternfall Tactics

**One line:** a complete, original turn-based tactics battle on a lantern-lit
river bridge — five lantern-keepers against six gloom raiders, played offline
in a desktop browser from static files.

## What the screenshots show

1. `screenshots/1-move-range.png` — Bryn the Sky Archer's turn: her full
   movement range in blue, the speed-ordered turn bar on top, objective and
   unit card on the right.
2. `screenshots/2-attack-forecast.png` — Aria beside Rook on the bridge road:
   red target ring plus a live combat forecast (damage range, counterattack).
3. `screenshots/3-bridge-clash.png` — mid-battle round 3 at the bridge:
   ember splash damage numbers, particles, wounded units, battle log.
4. `screenshots/4-victory.png` — the rout complete: dawn victory card over
   the map the player just cleared.

All four are renders of `game/index.html`'s own draw code in its staged
`#shot-*` states (genuine positions drawn by the normal renderer).
They were produced offline by executing that draw code through
`tools/render-shots.mjs` + `tools/rasterize.py` because no desktop Chrome
was available in the build sandbox; re-shoot them in Chrome before
submitting with `tools/shots.mjs`, which also smoke-tests a full battle.

## Rules in brief

- **Grid & terrain:** 13×9 map — meadow, pinewood (+2 defence, cost 2),
  hills (+2, cost 2), a river crossed at one bridge, a lantern road, and an
  old fort (+3 defence, heals 4 HP/round).
- **Turn order:** every unit acts once per round in speed order; the queue
  is always visible in the top bar, active unit glowing.
- **Units:** Lantern Blade, Sky Archer (range 2–3), Ember Mage (splash),
  Dawn Cleric (heals allies), Bridge Lancer vs. Gloom Captain (boss),
  two raiders, hex archer, brute and hex mage. Each has HP/attack/defence/
  move/range/speed, shown on the unit card.
- **Combat:** damage = attack − defence − terrain ± variance, 10% criticals,
  half-damage counterattacks when the defender's range covers the attacker,
  forecast before you commit, undo before you strike.
- **Enemy AI:** evaluates every reachable tile × target by expected damage,
  kill bonus, counterattack risk and terrain cover; otherwise advances
  toward the nearest keeper through cover.
- **End:** rout all six raiders to win; lose if all five keepers fall.
  The map always ends — one battle, roughly 5–8 rounds.

## Craft notes

- Everything is drawn procedurally on canvas (terrain, trees, water,
  lantern glow, cloaked units with team rings, HP bars, particles, floating
  damage numbers, screen shake) — no image assets, no network requests.
- Sound is synthesized with WebAudio (hits, crits, heals, victory chime),
  mutable from the top bar.
- Mouse and keyboard both play the whole game; a help card explains the
  rules in-game.
- `main.ts` (Node 22) copies `game/`, `screenshots/`, this dossier, the
  README and the license into the output directory with a deterministic
  sha256 manifest.

## Originality

Name, setting, units, art and code are original to this entry, written for
this bounty; no commercial game's assets, names or layouts are used.
