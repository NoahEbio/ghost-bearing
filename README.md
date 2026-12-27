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
npm run sim      # 250 AI vs AI balance matches on randomized charts
npm run e2e      # Playwright browser checks
npm run build    # static client in dist/
```

The static build uses relative asset URLs, so it can be hosted from a subpath such as `https://noahebio.github.io/ghost-bearing/`. Solo vs AI and Hot-Seat run in the browser. Local and Render pages talk to the same-origin Node server. The GitHub Pages build connects Online Rooms to `wss://ghost-bearing.onrender.com/ws` and shows a waking-server status while the free Render instance spins up.

Create an online room, then use **Share Invite Link** or **Copy Invite Link** to send `https://<host><path>?room=CODE`. Opening that link joins the room. After a finished online match, **Rematch** keeps both captains in the same room and starts a fresh chart once both accept. `render.yaml` deploys the Node + WebSocket server (`npm ci && npm run build`, `npm start`, health check `/api/health`).

## Rules (v2)

Each turn a captain may move one ship and fire one shot, in either order, then ends the turn. Islands block movement; shells arc over them. Each fleet has two Scout hulls of 1 tile, one Cruiser of 2 tiles, and one Battleship of 3 tiles. Cruisers and battleships sail forward or backward on their heading, or spend the move to turn 90°. Scouts sail cardinally and face the direction of the last step. Any hull tile can pick up the enemy flag or carry it home. A hit on any hull tile damages the ship's shared HP pool; at 0 HP the whole ship sinks. Bring the flag home to win, or sink all four enemy ships.

| Ship | HP | Move | Vision | Fire | Damage |
| --- | --- | --- | --- | --- | --- |
| Scout | 3 | 5 | 3 | 3 | 1 |
| Cruiser | 4 | 3 | 4 | 4 | 1 |
| Battleship | 5 | 4 | 3 | 3 | 2 |

Scout HP stays below Cruiser HP, and Cruiser HP stays below Battleship HP. Battleship shots deal 2 damage. Scout HP 3 keeps a Battleship hit from sinking a full-health Scout, so flag runs stay contested. Each match seeds a 180-degree-symmetric island chart, mirrored flags, and independently placed starting fleets.

## Balance snapshot

250 AI-vs-AI matches on randomized seeded charts:

- Azure / Crimson: 49.6% / 50.4%
- Draws: 2
- Average length: 29.55 turns
- Flag capture / fleet elimination: 37.1% / 62.9%
- Smoke-trail counter-hit rate: 51.5%
