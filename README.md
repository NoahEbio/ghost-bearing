# Ghost Bearing

Two-player, turn-based naval Capture the Flag. Fleets move and fire each turn, and every shot leaves a smoke trail the opponent can read for one turn.

## Modes

- **Hot-Seat** — pass-and-play with a privacy handoff between turns
- **Solo vs Tactical AI** — fog-fair computer opponent
- **Online Room Play** — create or join a 6-character room over WebSockets

## Scripts

```bash
npm install
npm run dev      # http://127.0.0.1:3000
npm test         # rules + multiplayer fog-of-war tests
npm run sim      # 240 AI vs AI balance matches
npm run e2e      # Playwright browser checks
```

## Rules (v1)

Each turn a captain may move one ship up to its range and fire one shot, in either order, then ends the turn. Islands block movement; shells arc over them. Moving onto the enemy flag picks it up. Bring that flag home to win, or sink all three enemy ships.

| Ship | HP | Move | Vision | Fire | Damage |
| --- | --- | --- | --- | --- | --- |
| Scout | 4 | 4 | 3 | 3 | 1 |
| Cruiser | 3 | 2 | 2 | 4 | 1 |
| Battleship | 4 | 1 | 2 | 5 | 2 |

Scout and battleship values were tuned after AI self-play. The original scout (HP 2 / Move 3) and battleship (Fire 6) produced almost no flag captures.

## Balance snapshot

240 AI-vs-AI matches on the live rules engine:

- Azure / Crimson: 50.9% / 49.1%
- Average length: 36.2 turns
- Flag capture / fleet elimination: 25% / 75%
- Smoke-trail counter-hit rate: 55.5%
