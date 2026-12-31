# AGENTS.md — rules for anyone changing Kuki Galhang

Kuki Galhang (KGL, repo `Alalkipgen/KGL`) is an offline-first 3D battle game on real Tamu, Myanmar map
data: Three.js + TypeScript + Vite + vite-plugin-pwa on Cloudflare Pages, for modern mid-to-high phones
(Android Chrome first, iOS Safari second) and desktop browsers. The owner works from a phone with AI coding agents and GitHub Actions only. There is no laptop:
CI and the preview deploy are the whole test bench before the phone.

## Read first

1. this file
2. [docs/PLAN.md](docs/PLAN.md) — what is open, and the Walk-Test Exit Criteria
3. [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — modules, data flow, coordinates
4. [docs/DESIGN.md](docs/DESIGN.md) — for any HUD, controls or visual work
5. [docs/TESTING.md](docs/TESTING.md) — CI jobs and the phone bench
6. [docs/DECISIONS.md](docs/DECISIONS.md) — do not re-open settled decisions
7. [docs/GLOSSARY.md](docs/GLOSSARY.md) — the only names to use

## Hard invariants

- **One projection.** Every lat/lon ↔ metre conversion goes through `src/geo/`: Map Builder, Debug HUD,
  Bench Walk and Minimap alike. 1 unit = 1 m, X = East, −Z = North, Y = Up, origin 24.2157, 94.3041.
  Never store lat/lon in a Float32.
- **One winding.** Outer rings have `signedAreaXZ < 0` (counter-clockwise seen from above, North up),
  holes `> 0`. Roof normals face +Y; a wall edge (dx, dz) faces (−dz, dx). See ARCHITECTURE.md.
- **Flat world.** The ground is y = 0 everywhere. No terrain, interiors, walkable roofs, stairs or jumping.
- **The World Pack is the truth.** Collision, raycasts, spawns and bot paths go through `WorldQuery`.
  Never raycast the Render Pack and never use a Three.js `Raycaster` on chunk meshes.
- **No runtime triangulation.** No `ExtrudeGeometry`, `Shape` or earcut in `src/`. Map Builder bakes geometry.
- **Keep CPU copies.** Never free BufferAttribute arrays after upload: Context Resume re-uploads from them.
- **No per-frame allocation** in `world`, `sim`, `render` or `input` hot paths. Reuse vectors and arrays.
- **Offline at runtime.** No CDN, font, script or analytics request after install. Everything the game
  needs is precached, except the HD Pack of HD 3D, the default: it is fetched on the first open and kept in
  the Cache API. Room Code Multiplayer is the only planned network feature.
- **Neutral Sites.** Religious buildings are never a spawn, bot target, objective or Story Missions target.
- **ODbL.** The Credits Screen works offline and credits OpenStreetMap contributors and Microsoft Global ML
  Building Footprints. The packs are offered under ODbL (DECISIONS.md › Map data and licensing).
- **Pinned versions.** `three` and `vite-plugin-pwa` are pinned to exact versions; use only that version's
  API. No new dependency without a DECISIONS.md line saying why.

## Module boundaries

| Module | May import | Must not import |
|---|---|---|
| `src/geo/` | nothing from `src/` | `three`, DOM |
| `src/world/` | `geo` | the Three.js scene graph (`Object3D`, `Mesh`, `Scene`, loaders, renderer), DOM; runs in Node |
| `src/sim/` | `geo`, `world` | `Object3D` and the scene graph, DOM |
| `src/render/` | `three`, `geo`, `world` (read), sim state (read) | writes to sim state, `input` |
| `src/input/` | sim `Intent` types and `ACTION` bits | `three`, `render` |
| `src/ui/` | sim state and tables (read), render stats (read), `input` settings | scene graph changes |
| `tools/map-builder/` | `src/geo/`, `src/world/`, Node | `src/render/`, `src/ui/` |

The `check` job enforces this table with `no-restricted-imports` once `src/` exists.

## Mobile budgets

| Budget | Limit |
|---|---|
| Draw calls, any CI Pose | Classic ≤ 25; HD 3D ≤ 60, round the South Checkpoint or Police Station ≤ 85 |
| Triangles drawn, any CI Pose | Classic ≤ 200k; HD 3D ≤ 500k, round the South Checkpoint or Police Station ≤ 700k |
| Render size (Pixel Cap) | ~1 MP: pixel ratio = min(devicePixelRatio, √(1,000,000 ÷ CSS pixels)), set on start, resize and rotation only |
| Frame Cap | 60 fps, evenly paced (90 Hz draws 45, 120 Hz 60); Home Lobby 30 |
| Sim Loop | fixed 60 Hz, at most 5 steps per frame |
| Precache total (dist bytes) | ≤ 7 MB; one file ≤ 8 MiB (`maximumFileSizeToCacheInBytes`) |
| HD Pack (not precached) | ≤ 60 MB; one file < 25 MiB; textures ≤ 215 MB on the GPU |
| WebGL texture and target memory, HD 3D | ≤ 250 MB |
| Render Pack / World Pack / Ground Raster | ≤ 4 MB / ≤ 1 MB / ≤ 1.5 MB |
| JavaScript | ≤ 318 KB gzip |
| Cold offline start → controllable | ≤ 5 s target phone, ≤ 8 s low-end reference (Classic) |

A budget changes only with a DECISIONS.md line in the same pull request.

## Names and labels

- **Feature Names only.** Commit messages, PR titles and bodies, branch names, file names, code comments
  and docs name the feature from GLOSSARY.md ("World Pack", "Walk Controls"), never a phase, gate,
  step, task, PR or decision number.
- A new feature gets its name in GLOSSARY.md first, in the same pull request.
- Docs are English, short and concrete. A comment says what the code does and why.
- `python3 tools/check-labels.py` must pass. CI runs it on every push and pull request, over files,
  file names, commit messages, the branch name and the PR title and body.

## Workflow

- Branch from `main` as `work/<slug>`: lowercase words and hyphens, e.g. `work/tamu-world-pack`.
  Never commit to `main` directly.
- One feature per pull request; aim under ~400 changed lines, generated files excluded.
- Before coding: restate the task and list the files and doc sections it touches. If a doc is unclear,
  add the question to PLAN.md › Open owner decisions instead of guessing.
- Commit messages are one plain sentence about the change: `Slide the player along Collision Rings`.
- CI builds `dist/` once, tests it and deploys that same `dist/` as a Cloudflare Pages preview. The owner
  tests the preview URL on the phone.

## Pull request checklist

- [ ] Title and description name the feature(s) from GLOSSARY.md
- [ ] PLAN.md status updated; ARCHITECTURE.md, DESIGN.md or DECISIONS.md updated if the change affects them
- [ ] Tests added or updated for the changed behaviour (unit, Collision Fuzz, CI Poses)
- [ ] Budgets hold (the `build` and `e2e` job summaries print them)
- [ ] No new dependency, or a DECISIONS.md line for it
- [ ] Preview URL opened on the phone and reached Offline Ready

## Definition of Done

- [ ] Every CI job is green, `labels` included
- [ ] The preview was deployed from the `dist/` that CI tested
- [ ] The game works offline after one online visit (the `offline` job proves it)
- [ ] No console errors in the `e2e` run; the Debug HUD shows no errors on the phone
- [ ] PLAN.md says what changed and what is next
- [ ] No TODO without an issue link

## When unsure

Choose the simpler design that keeps the phone fast and the game playable offline. Write the question
down. Do not build what PLAN.md does not list.

## Environment

Node 24 LTS and npm; Python 3 for the Label Check only. Headless Chromium in CI renders WebGL with
SwiftShader (TESTING.md).
