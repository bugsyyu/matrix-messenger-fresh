# MATRIX MESSENGER — build log

A Matrix-themed homage to https://messenger.abeto.co — a 3D tiny-planet courier
game rebuilt with a green-phosphor / digital-rain aesthetic, multi-agent realtime
sync, and a machine-readable ontology so any LLM agent can plug in and play.

---

## Milestone 1 — Research (DONE)

**Target**: messenger.abeto.co (HTTP 200 via browser UA; WebFetch blocked at 403).

**Stack detected**:
- Three.js (216 `THREE` refs, 118 `ShaderMaterial`, 146 `Scene`)
- EffectComposer + RenderPass + SMAA post-processing (pmndrs/postprocessing)
- DRACO mesh compression + KTX2 textures (Basis)
- Vite bundler, Svelte 5 runes (mount API in entry)
- 7 dedicated web workers: bitmap / charactergeo / collision / draco /
  exr / geometry / glyph / msdf

**Game design (reverse-engineered from asset tree)**:
- Tiny planet "small planet" courier sim
- ~20 NPCs (chef, diver, factory-worker × 3, fox, owl, scout, musician,
  caveman, alien, boss, mountainman, oldwoman, threekid, young-lady,
  female-scientist, male-scientist, office-worker)
- 6 deliverable items (note, postcard, letterwet, offering, samplebox,
  clothes)
- 7 ambient biomes (base, beach, city, factory, forest, temple, waterfalls)
- Character physics: walk / jump / land / swim / footsteps (water + dry)
- Quest dialogue system with bubble + emoji audio cues
- Camera: zoom-in / zoom-out / whoosh
- Stylized hand-drawn aesthetic + atmosphere + trees + grass + clouds +
  galaxy skybox

**Files saved** to `research/`: index.html, webgl.js (5KB entry/loader),
runtime.js, App3D.js (1.9MB main bundle), style.css, social.jpg.

---

## Milestone 2 — Architecture (IN PROGRESS)

**Tech decisions**:

| Layer            | Choice                                                          |
|------------------|-----------------------------------------------------------------|
| Bundler          | Vite 5                                                          |
| 3D engine        | Three.js (r160+)                                                |
| Post-processing  | three/examples EffectComposer (Bloom + FilmPass + RGB shift)    |
| Physics          | Custom spherical gravity (no full physics engine — KISS)        |
| Realtime         | Node `ws` server, JSON deltas at 20 Hz                          |
| UI / overlay     | Vanilla Svelte 5 + Tailwind-zero CSS (terminal panels)          |
| Ontology         | JSON-LD + plain JSON schema, served at `/ontology.jsonld`       |
| Agent bootstrap  | REST + WebSocket: `/agent/bootstrap`, `ws://…/agent`            |
| Deploy           | Single Node process serving Vite-built static + `ws` + HTTP API |

**Matrix visual language**:
- Background: solid `#000`
- Foreground green: `#00ff66` (signal), `#00aa44` (mid), `#003311` (dim)
- Hot accent: `#88ff88` for picked-up packages / interactive
- Typography: monospace (`JetBrains Mono` / `Fira Code` fallback to
  `ui-monospace`)
- Digital rain on canvas behind 3D world (low alpha)
- Wireframe planet + low-poly meshes, vertex glow shader
- Scanline overlay + chromatic aberration (subtle)
- "Glitch" pulse when a delivery is completed
- All NPCs rendered as **green wireframe humanoid silhouettes**
- Packages = pulsating green octahedra with "PACKAGE 0x?" ID label
- Mission text typed out terminal-style at bottom of screen

**Gameplay (mini-MVP scope)**:
- Spherical world, gravity normal-to-surface
- WASD to walk on the planet, Space to jump
- E to pick up / drop the package you're touching
- NPCs walk to fixed waypoints; sender NPC stays put with package
- Pick up at sender, deliver to receiver — wins a "DELIVERY" score
- Realtime: every connected client / agent appears as another walking
  silhouette, position broadcast at 20 Hz
- Ontology drives mission generation: server selects a sender + receiver +
  item, broadcasts mission to all agents

**Repo layout** (planned):
```
/home/cym/abeto-fresh/
├── PROGRESS.md          (this file)
├── README.md
├── package.json         (workspace root, runs server + builds client)
├── server/
│   ├── index.mjs        (Node + Express + ws + ontology API)
│   ├── world.mjs        (authoritative game state, mission generator)
│   └── ontology.mjs     (ontology schema + JSON-LD)
├── client/
│   ├── index.html
│   ├── vite.config.js
│   ├── src/
│   │   ├── main.js
│   │   ├── scene.js     (Three.js scene + post-fx)
│   │   ├── planet.js    (spherical world + grass + skybox)
│   │   ├── player.js    (local controls + camera follow)
│   │   ├── net.js       (WebSocket client + state sync)
│   │   ├── ui.js        (terminal HUD + mission log + digital rain)
│   │   ├── shaders/     (matrix.frag/vert, glitch, scanline)
│   │   └── style.css
│   └── public/
└── ontology/
    └── matrix-messenger.jsonld   (single source of truth, copied at build)
```

---

## Milestone 3 — Implementation (TODO)
## Milestone 4 — Ontology (TODO)
## Milestone 5 — Polish + deploy (TODO)
