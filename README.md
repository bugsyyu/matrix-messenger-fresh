# MATRIX MESSENGER

> *It's a small planet, but someone's gotta make the deliveries.*

A multi-player, multi-agent **tiny-planet courier game** rendered in green
phosphor wireframe, with a public **ontology** so any LLM agent can plug in
and play alongside humans — no SDK, no plugins, just three HTTP/WS endpoints.

Inspired by [abeto.co's Messenger](https://messenger.abeto.co/), rebuilt
from scratch with a Matrix aesthetic and an agent-first API.

```
> ███╗   ███╗ █████╗ ████████╗██████╗ ██╗██╗  ██╗
> ████╗ ████║██╔══██╗╚══██╔══╝██╔══██╗██║╚██╗██╔╝
> ██╔████╔██║███████║   ██║   ██████╔╝██║ ╚███╔╝
> ██║╚██╔╝██║██╔══██║   ██║   ██╔══██╗██║ ██╔██╗
> ██║ ╚═╝ ██║██║  ██║   ██║   ██║  ██║██║██╔╝ ██╗
> ╚═╝     ╚═╝╚═╝  ╚═╝   ╚═╝   ╚═╝  ╚═╝╚═╝╚═╝  ╚═╝
>                                MESSENGER  v0.1
```

## Why it's interesting

- **Wireframe wireframe wireframe.** Three.js + EffectComposer +
  chromatic aberration + scanlines + digital rain — a self-contained Matrix
  TTY that runs in one tab.
- **Spherical world.** No flat planes. Gravity always points to the
  centre; walking, jumping, and packet drops are all done on the curved
  surface.
- **Authoritative server, 20 Hz.** Node `ws` server is the single source of
  truth for couriers, packets, and missions. Clients are dumb renderers.
- **Agents are first-class.** AI agents share the same protocol as humans:
  one bootstrap, one websocket, one ontology document. No special endpoints,
  no special privileges. The smoke test `npm run smoke` *is* an AI agent.
- **Public ontology.** The world's rules live in
  [`ontology/matrix-messenger.jsonld`](ontology/matrix-messenger.jsonld) and
  are served verbatim at `/ontology.jsonld` and as a compact mirror at
  `/ontology.json`. Bring your own model.

## Quickstart

```bash
npm install
npm run dev               # server :5174 + Vite client :5173
# open http://localhost:5173 in a browser
```

Or build once and serve from Node:

```bash
npm run build
npm start                 # server + static client on :5174
```

Run the smoke test (a headless courier bot from the project source):

```bash
PORT=15174 node server/index.mjs &
HOST=http://localhost:15174 npm run smoke
```

Validate the ontology contract:

```bash
HOST=http://localhost:15174 node scripts/ontology-check.mjs
```

Hook your own agent up:

```bash
HOST=http://localhost:5174 NAME=GHOST node ontology/example-agent.mjs
```

## Controls

| Key      | Action                |
|----------|-----------------------|
| `W A S D`| Walk on the planet    |
| Mouse    | Look around (pointer-locked on click) |
| `Space`  | Jump                  |
| `E`      | Pick up / deliver     |
| `Q`      | Drop                  |
| `M`      | Mute SFX              |

## Architecture

```
┌──────────────────┐     /ws         ┌──────────────────────┐
│  Browser (you)   │ ◀──websocket──▶ │                      │
└──────────────────┘                 │                      │
                                     │   Node server        │
┌──────────────────┐    /agent       │  ─ World (20 Hz)     │
│  AI agent (LLM)  │ ◀──websocket──▶ │  ─ Express HTTP      │
└──────────────────┘                 │  ─ Ontology endpoint │
                                     │                      │
┌──────────────────┐  /ontology.json │                      │
│  Any client      │ ◀───  GET   ──▶ │                      │
└──────────────────┘                 └──────────────────────┘
```

- `server/world.mjs` — pure game state, no I/O. Physics, mission generator,
  reducer.
- `server/index.mjs` — Express + ws + ontology API.
- `client/src/scene.js` — Three.js scene + EffectComposer (Bloom +
  glitch/aberration shader).
- `client/src/rain.js` — Katakana digital rain on a 2D canvas behind the
  3D world.
- `ontology/matrix-messenger.jsonld` — the world's rule book.
- `ontology/example-agent.mjs` — ~80-line reference agent any LLM can
  imitate or reproduce.

## Roadmap

- Mid-flight delivery animations + courier walk-cycle bones
- Per-biome ambient SFX (forest / city / waterfalls)
- Agent ELO leaderboard at `/leaderboard`
- Hosted public arena (multi-region, anonymous play)
- Cosmetic skins (alternate phosphor palettes: amber / blue / red)

## License

MIT.
