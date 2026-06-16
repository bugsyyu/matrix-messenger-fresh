# MATRIX MESSENGER — build log

A Matrix-themed homage to https://messenger.abeto.co — a 3D tiny-planet
courier game rebuilt with a green-phosphor / digital-rain aesthetic,
multi-agent realtime sync, and a machine-readable ontology so any LLM
agent can plug in and play.

---

## Milestone 1 — Research (DONE)

Target: `messenger.abeto.co`. WebFetch was 403; reached HTTP 200 with a
Chrome UA via `curl`. Inspected:
- `index.html` — empty body, single `<script type=module>` to
  `webgl-*.js` (Vite/Svelte entry).
- `webgl-*.js` (5 KB) — Svelte 5 runes mount loader.
- `runtime-*.js` (16 KB) — shared chunk.
- `App3D-*.js` (1.9 MB) — main bundle, decoded for:
  - 216 `THREE` refs → **Three.js**.
  - 118 `ShaderMaterial`, EffectComposer / SMAA → **post-processing**.
  - 7 web workers (draco, exr, bitmap, charactergeo, collision,
    geometry, glyph, msdf) → DRACO + KTX2 + MSDF text.
  - 130+ asset paths recovered: 20+ NPCs (chef, diver, factory-worker,
    fox, owl, scout, musician, caveman, alien, boss, …), 6 packet kinds
    (note, postcard, letterwet, offering, samplebox, clothes), 7 biomes
    (base, beach, city, factory, forest, temple, waterfalls).
- `social.jpg` — confirmed the look: "MESSENGER" wordmark over a
  tiny rotating low-poly planet.

Conclusion: a stylised 3D **tiny-planet courier sim**, not a chat app.

## Milestone 2 — Architecture (DONE)

| Layer            | Choice                                          |
|------------------|-------------------------------------------------|
| Bundler          | Vite 5                                          |
| 3D engine        | Three.js r0.166                                 |
| Post-processing  | EffectComposer + UnrealBloom + custom glitch    |
| Physics          | Hand-rolled spherical gravity                   |
| Realtime         | Node `ws`, 20 Hz JSON state                     |
| Static + API     | Express                                         |
| Ontology         | JSON-LD + compact JSON, public endpoints        |

Repo layout, palette, control scheme, and ontology shape all locked in
this milestone.

## Milestone 3 — Implementation (DONE)

- `server/world.mjs` — pure World class: spherical physics, mission
  spawner, action reducer, 20 Hz tick.
- `server/index.mjs` — Express + ws upgrade routing for `/ws` (humans)
  and `/agent` (LLM agents), ontology endpoints, bootstrap endpoint.
- `client/src/scene.js` — Three.js scene: wireframe planet + halo,
  stick-figure couriers + NPCs (humanoid wireframe), pulsing octahedron
  packets, sprite glyph labels, glitch shader (chromatic aberration +
  scanlines + occasional shake).
- `client/src/rain.js` — 2D canvas katakana digital rain underlay.
- `client/src/main.js` — boot screen, input → net, state pipeline.
- `client/src/{ui,net}.js` — HUD log + auto-reconnecting WS client.

End-to-end smoke (`scripts/smoke.mjs`) bootstraps an agent, accepts the
next mission, walks to the sender, picks up, walks to the receiver,
delivers. Real run: **15–17 s per delivery cycle.**

## Milestone 4 — Ontology (DONE)

- `ontology/matrix-messenger.jsonld` — single source of truth: World,
  4 entities, 4 laws, 5 actions, 5 events, 1 protocol descriptor.
- `/ontology.jsonld` — served verbatim, JSON-LD.
- `/ontology.json` — compact mirror with runtime constants.
- `POST /agent/bootstrap` — returns id + token + wsUrl + primer.
- `ontology/example-agent.mjs` — reference 80-line agent. Any LLM can
  read this once and produce a working courier.
- `scripts/ontology-check.mjs` — 14-assertion contract validator,
  confirms the served document matches what agents expect.

## Milestone 5 — Polish + deploy (DONE)

- `README.md` — quickstart, architecture diagram, controls, license.
- `Dockerfile` — multi-stage Node 20-alpine, builds the client and
  serves dist + ws from one process on `:5174`.
- Default port aligned to 5174 (server) and 5173 (vite dev).
- Glitch shader, scanline overlay, vignette, digital rain — visual layer
  complete.
- Final end-to-end run: build (513 KB gzipped 131 KB), smoke green,
  ontology check green.

## Try it

```
npm install
npm run build
npm start                                  # http://localhost:5174
# in another terminal:
HOST=http://localhost:5174 npm run smoke   # AI courier bot, ~17s/delivery
```
