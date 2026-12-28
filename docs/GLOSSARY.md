# Glossary

The canonical Feature Names of Kuki Galhang. Commit messages, PR titles and bodies, branch names, file
names, code comments and docs use these names exactly. A new feature gets its name here first, in the same
pull request. `tools/check-labels.py` blocks numbered work labels everywhere except this file.

## Project

| Name | Meaning |
|---|---|
| Kuki Galhang | App title: manifest `name`, Tap to Start, Credits Screen |
| KGL | Short name: manifest `short_name`, home-screen label, repo `Alalkipgen/KGL` |
| Tamu Core | The 2 × 2 km playable square centred on 24.2157, 94.3041 |
| Tamu City Box | Full city bbox S 24.1889, W 94.2914, N 24.2361, E 94.3234; Raw Map Data is clipped to it |

## Milestones

| Name | Contains | Starts when |
|---|---|---|
| Walk-Test Milestone | PWA Shell, World Pack, Render Pack, Walk Controls, in that order | now |
| Combat Milestone | Wave Survival | every Walk-Test Exit Criteria row passes |
| Expansion Milestone | Story Missions, then optional Room Code Multiplayer | Wave Survival ships |

## Features

### App shell and UI — `src/ui/`

| Name | What it does | Where |
|---|---|---|
| PWA Shell | Vite + TypeScript + Three.js app: manifest, service worker, `404.html`, Frame Cap, Context Resume | `work/scaffold-pwa` |
| Tap to Start | First screen; its tap enters fullscreen, locks landscape, adds the Back Guard entry and later unlocks audio | `src/ui/` |
| Back Guard | `pushState` entry made after Tap to Start; the Android back gesture opens Pause instead of leaving | `src/ui/` |
| Pause | Overlay for back gesture, Esc, hidden page and context loss: Resume, Credits Screen, Update Prompt | `src/ui/` |
| Offline Ready | Badge shown once the precache is complete and `navigator.storage.persist()` was asked | `src/ui/` |
| Update Prompt | `registerType: 'prompt'`: a new version waits until the player taps Update on Tap to Start or Pause | `src/ui/` |
| Credits Screen | Offline ODbL attribution and third-party licences | `src/ui/` |
| Debug HUD | `?debug=1` overlay refreshed at 4 Hz: frame times, draw calls, triangles, render size, GPU, lat/lon, Look Probe, recent errors | `src/ui/` |
| Look Probe | Debug HUD line naming the building in the crosshair (id, height) through `WorldQuery.raycast` | `src/ui/` |
| Bench Walk | `?bench=1`: 90 s scripted walk on a fixed Road Graph loop, then Copy JSON | `src/ui/` |
| Settings Screen | What the player can change, kept on the phone; opens from Tap to Start and Pause | `src/ui/` |

### Map data and Map Builder — `tools/map-builder/`, `data/`

| Name | What it does | Where |
|---|---|---|
| Raw Map Data | Committed OSM and Microsoft footprint subset for the Tamu City Box, with a source manifest | `data/raw/` |
| Map Builder | Offline, deterministic Node builder: Raw Map Data → World Pack, Render Pack, Ground Raster, Map Report; `--fetch` refreshes Raw Map Data | `tools/map-builder/` |
| Landmark Overrides | Hand-set height and colour for a named building (by point) or compound (by OSM outline) | `data/landmarks.json` |
| Alignment Check | Measures road length inside footprints and finds the footprint shift that minimises it | Map Builder |
| Neutral Sites | Religious buildings flagged `neutral`: never a spawn, target or objective. Found in OpenStreetMap, plus a hand-listed file, each entry with its source; names still without a location are listed there too | Map Builder, World Pack, `data/neutral-sites.json` |
| Map Report | Counts, repairs, drops, Alignment Check result, Spawn Points and pack sizes, plus a top-down PNG, posted on the PR | `map` job |

### World — `src/world/`

| Name | What it does | Where |
|---|---|---|
| World Pack | Versioned binary: Collision Rings, Spatial Grid, Road Graph, Spawn Points, Neutral Sites, POIs | `world-pack.bin` |
| Collision Rings | Union of building footprints, plus water and Tamu Core bounds; every edge keeps a height, kind and building id | World Pack |
| Spatial Grid | 8 m cells over the Tamu Core; CSR arrays of edge indices | World Pack |
| Road Graph | OSM road junction graph with lengths, classes and clearance-checked edges | World Pack |
| Spawn Points | Validated player positions and headings on Road Graph nodes | World Pack |
| WorldQuery | Pure TypeScript API: `moveCircle`, `raycast`, `isBlocked`, `spawns` | `src/world/` |
| Collision Fuzz | Node test: 10k random moves through `moveCircle`, never inside a ring, never NaN | `check` job |

### Render — `src/render/`

| Name | What it does | Where |
|---|---|---|
| Render Pack | GLB of 16 chunk meshes (500 m) with baked vertex colours, and the prop points | `render-pack.glb` |
| Surface Code | Vertex alpha naming a surface and the bay along a wall, read by the surface shader | `src/world/format.ts` |
| Prop | A tree, plant or utility pole; drawn only, never collided with | `src/render/` |
| Ground Raster | 2048² image of ground, roads and water on one ground mesh | `ground.webp` |
| Baked Lighting | Sun and facing shade plus fake AO, written into vertex colours by Map Builder | Map Builder |
| Pixel Cap | Render size held near 1 MP; set on start, resize and rotation only | `src/render/` |
| Frame Cap | 60 fps limit on high-refresh screens | `src/render/` |
| Context Resume | Pause on `webglcontextlost`; redraw from kept arrays after restore | `src/render/` |

### Sim and input — `src/sim/`, `src/input/`

| Name | What it does | Where |
|---|---|---|
| Sim Loop | Fixed 60 Hz step over plain-data actors | `src/sim/` |
| Actor | Plain-data position, heading, velocity and radius; the player and Bots alike | `src/sim/` |
| Intent | One frame of wanted action: move, look, sprint (fire later) | `src/sim/` |
| Walk Controls | First-person move and look on touch and desktop, sliding along Collision Rings | `work/player-controls-collision` |
| Floating Joystick | Left-zone stick that moves under the thumb, ≥ 32 dp from screen edges | `src/input/` |
| Edge Sprint | Pushing the Floating Joystick to its rim sprints | `src/input/` |
| Look Drag | Right-zone drag turns the camera | `src/input/` |
| Gyro Look | Turning the phone turns the camera; optional | `src/input/` |
| Input Reset | Clears pointers and Intent on `pointercancel`, `lostpointercapture`, `blur`, `visibilitychange` | `src/input/` |
| Desktop Controls | WASD, Shift to sprint, Pointer Lock look | `src/input/` |

### Testing and delivery

| Name | What it does | Where |
|---|---|---|
| Label Check | Blocks numbered work labels in files, file names, commits, branch names and PR text | `tools/check-labels.py` |
| CI Poses | Five fixed camera poses for screenshots and budget checks | `e2e` job |
| Offline Test | Kills the preview server and reloads; the game must still boot | `offline` job |
| Preview Deploy | `wrangler pages deploy` of the tested `dist/`; URL commented on the PR | `deploy` job |
| Walk-Test Exit Criteria | The numbers in PLAN.md real phones must meet before the Combat Milestone | PLAN.md |

### Combat Milestone

| Name | What it does |
|---|---|
| Wave Survival | Solo match against waves of Bots spawning on Road Graph nodes 35–120 m from the player; no Ally AI |
| Bots | Enemy actors that move on the Road Graph and use the player's `moveCircle` |
| Weapons | Hitscan shots through `WorldQuery.raycast` |
| Combat HUD | Health, ammo, wave and the fire button |
| Minimap | Ground Raster with the player and Bots, placed by the same projection |

### Expansion Milestone

| Name | What it does |
|---|---|
| Story Missions | 3–5 data-driven JSON missions with Radio Text; no 3D cutscenes |
| Radio Text | Mission dialogue shown as timed text lines |
| Room Code Multiplayer | Optional rooms joined by code, relayed by a Cloudflare Durable Object over WebSockets |

## Words not to use

Earlier plans used numbered labels. Use the name on the right.

| Old label | Use instead |
|---|---|
| Gate 1, first gate, PR 1–3 | Walk-Test Milestone |
| Gate 2, second gate, PR 4–6 | Combat Milestone |
| Gate 1 pass criteria | Walk-Test Exit Criteria |
| PR 1, scaffold | PWA Shell |
| PR 2, PR2a, Tamu Map Builder (data half) | World Pack, Map Builder |
| PR2b, Tamu Map Builder (render half) | Render Pack |
| PR 3, first-person walk and collision | Walk Controls |
| PR 4, weapons and bot AI | Weapons, Bots |
| PR 5, match loop, HUD, audio | Wave Survival, Combat HUD |
| PR 6, mobile polish | the feature being polished, by name |

## Tokens that look like labels

Allowed, and known to the Label Check: percentiles `p50`, `p95`, `p99`; `WGS84`, `WebGL2`, `2D`, `3D`,
`2.5D`, `4G`; GPU, chip and phone names such as `Mali-G52`, `Helio G85`, `Unisoc T606`, `Galaxy S23`;
`UTF-8`, `SHA-256`; issue links like `#12`; GitHub's squash suffix `(#12)` and `Merge pull request #12
from …` subjects.
