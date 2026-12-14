# Lanternfall Tactics 🏮

<!-- Before submitting: replace YuC052/lanternfall-tactics in the three badge URLs below
     with the public GitHub repository this entry is entered from. -->
[![make.fun bounty](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![rank](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/YuC052/lanternfall-tactics/rank.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)
[![reward](https://make.fun/badge/best-turn-based-tactics-game-20261213-1600/YuC052/lanternfall-tactics/reward.svg)](https://make.fun/bounty/best-turn-based-tactics-game-20261213-1600)

An original, complete **turn-based tactics game** that plays offline in a
desktop browser from its own files. Raiders are coming down the river road to
snuff the bridge lanterns; command five lantern-keepers against the Gloom
Captain and rout the band before dawn.

## Play

Open [`game/index.html`](game/index.html) in Chrome (or any desktop browser).
No server, no network, no build step.

- Units act one at a time in **speed order** — the top bar is the turn order.
- Click a **blue tile** to move, then a **red-ringed enemy** to attack.
  A combat forecast (damage range, counterattack, kill chance) appears first.
- Archers strike from 2–3 tiles, the ember mage splashes neighbours,
  the cleric heals allies, defenders counterattack inside their range.
- Pinewood and hills cost 2 movement and grant +2 defence; the old fort
  grants +3 and heals its holder each round. The river is crossed at the bridge.
- Keyboard: arrows move the cursor, `Enter` confirms, `Esc` undoes a move,
  `Space` waits. Enemy AI picks targets by damage, kills and cover.

## Run the entry program

```sh
node main.ts   # Node 22.18+; writes game/, screenshots/, dossier to out/
```

## Layout

- `game/` — the playable game (`index.html`, `style.css`, `game.js`)
- `screenshots/` — real renders of the game running in Chrome
- `dossier.md` — design notes for the judges
- `main.ts` — entry program; copies the deliverables to the output directory
- `vendor/makefun-game.ts` — copied unchanged from the competition kit

## License

MIT — see [LICENSE](LICENSE).
