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
npm run sim      # 400 AI vs AI balance matches
npm run e2e      # Playwright browser checks
npm run build    # static client in dist/
```

The static build uses relative asset URLs, so it can be hosted from a subpath such as `https://noahebio.github.io/ghost-bearing/`. Solo vs AI and Hot-Seat run in the browser. Online rooms need the Node server (`npm run dev` or `npm start`).

Create an online room, then use **Share Invite Link** or **Copy Invite Link** to send `https://<host><path>?room=CODE`. Opening that link joins the room. `render.yaml` deploys the Node + WebSocket server (`npm ci && npm run build`, `npm start`, health check `/api/health`).

## Rules (v2)

Each turn a captain may move one ship and fire one shot, in either order, then ends the turn. Islands block movement; shells arc over them. Scout hulls are 1 tile, cruisers 2, and battleships 3. Cruisers and battleships sail forward or backward on their heading, or spend the move to turn 90°. Scouts sail cardinally and face the direction of the last step. Any hull tile can pick up the enemy flag or carry it home. A hit on any hull tile damages the ship's shared HP pool; at 0 HP the whole ship sinks. Bring the flag home to win, or sink all three enemy ships.

| Ship | HP | Move | Vision | Fire | Damage |
| --- | --- | --- | --- | --- | --- |
| Scout | 4 | 4 | 3 | 3 | 1 |
| Cruiser | 3 | 3 | 3 | 4 | 1 |
| Battleship | 4 | 2 | 2 | 5 | 1 |

Scout, cruiser, and battleship values were tuned after multi-tile AI self-play so neither fleet and neither win condition dominates. Battleship damage is 1 so a second-mover counter-volley cannot sink a cruiser before the reply.

## Balance snapshot

400 AI-vs-AI matches on the live rules engine:

- Azure / Crimson: 50.5% / 49.5%
- Average length: 20.34 turns
- Flag capture / fleet elimination: 67.8% / 32.3%
- Smoke-trail counter-hit rate: 41.3%
