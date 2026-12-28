# Architecture

How Kuki Galhang fits together: modules, data flow, coordinates and the pack formats. Names follow
[GLOSSARY.md](GLOSSARY.md); module import rules are in [AGENTS.md](../AGENTS.md).

## Data flow

```text
data/raw/ (OSM + Microsoft footprints + manifest)   data/landmarks.json
        │
        ▼  Map Builder — Node, offline, deterministic; runs in the CI `map` job
public/packs/  world-pack.bin · render-pack.glb · ground.webp · packs.json      (gitignored)
map-report.md · map-top.png                                                    (CI artefacts)
        │
        ▼  vite build — Workbox precaches every pack
dist/  ──► tested by CI ──► the same dist/ deployed to Cloudflare Pages
        │
        ▼  phone: service worker → loader checks magic bytes, version and byte length (packs.json)
world-pack.bin ─► src/world (WorldQuery) ─► src/sim (Sim Loop) ◄─ src/input (Intent)
render-pack.glb + ground.webp ─► src/render ◄─ reads sim state       src/ui ◄─ reads stats
```

A missing or wrong pack (Cloudflare serves `404.html`, never `index.html`, for unknown paths) stops on a
clear error screen, never a blank canvas.

## Modules

| Module | Owns | Runs in |
|---|---|---|
| `src/geo/` | Local projection, inverse, `signedAreaXZ`, winding helpers | browser, Node, Map Builder |
| `src/world/` | World Pack reader; `WorldQuery`: `moveCircle`, `raycast`, `isBlocked`, `spawns` | browser, Node |
| `src/sim/` | Sim Loop (fixed 60 Hz), Actors, Intent, later the match loop | browser, Node |
| `src/render/` | WebGLRenderer, camera, fog, Render Pack and Ground Raster loading, Pixel Cap, Frame Cap, Context Resume | browser |
| `src/input/` | Touch and desktop events → Intent; Floating Joystick, Edge Sprint, Look Drag, Input Reset | browser |
| `src/ui/` | DOM overlays: Tap to Start, Back Guard, Pause, Debug HUD, Bench Walk, Update Prompt, Offline Ready, Credits Screen | browser |
| `tools/map-builder/` | Raw Map Data → packs, Map Report | Node (CI) |

`src/main.ts` wires the modules together; `src/test-hooks.ts` exposes `window.__kgl` for CI.

### One frame

1. `input` turns pointer and key events since the last frame into one Intent.
2. `sim` runs as many fixed 60 Hz steps as the elapsed time needs (at most 5; extra time is dropped).
   Movement goes through `WorldQuery.moveCircle`.
3. `render` interpolates between the last two sim states, draws, and respects the Frame Cap.
4. `ui` refreshes the Debug HUD at 4 Hz with `textContent` only.

## Coordinates and winding

- **Origin** 24.2157 N, 94.3041 E. **Axes** X = East, Y = Up, −Z = North. **Unit** 1 m.
- **Projection** (WGS84, local tangent plane at the origin, φ0 = 24.2157°):
  - metres per degree of latitude `mLat = 111132.92 − 559.82·cos 2φ0 + 1.175·cos 4φ0 − 0.0023·cos 6φ0` ≈ 110,761.33
  - metres per degree of longitude `mLon = 111412.84·cos φ0 − 93.5·cos 3φ0 + 0.118·cos 5φ0` ≈ 101,581.43
  - `x = (lon − 94.3041) · mLon`, `z = −(lat − 24.2157) · mLat`; the inverse is exact.
- **Test vectors** for `src/geo/` (±0.01 m):

| lat, lon | x, z (m) |
|---|---|
| 24.2157, 94.3041 | 0, 0 |
| 24.2257, 94.3141 | 1015.81, −1107.61 |
| 24.2361, 94.3041 (Tamu City Box north) | 0, −2259.53 |
| 24.1889, 94.3041 (Tamu City Box south) | 0, 2968.40 |
| 24.2157, 94.2914 (Tamu City Box west) | −1290.08, 0 |
| 24.2157, 94.3234 (Tamu City Box east) | 1960.52, 0 |

- **Precision.** Map Builder computes in float64; packs store metres in Float32 (±1000 m → sub-millimetre).
  lat/lon never go into a Float32.
- **Tamu Core** is x, z ∈ [−1000, 1000). Chunk column = ⌊(x + 1000) ÷ 500⌋, row = ⌊(z + 1000) ÷ 500⌋, 4 × 4.
  A building belongs to the chunk of its footprint centroid and is never clipped.
- **Winding.** `signedAreaXZ = ½ Σ (xᵢ·zᵢ₊₁ − xᵢ₊₁·zᵢ)`. Outer rings are `< 0` (counter-clockwise seen from
  above with North up); holes are `> 0`. Because −Z is North, this sign is the opposite of the same ring in
  lon/lat — always convert with `src/geo/`, never by hand.
- **Normals.** Roof triangles keep ring order, so their normal is +Y; Map Builder asserts it. For an outer
  ring edge (dx, dz) the outward wall normal is (−dz, dx).
- **Flat world.** Ground y = 0. Walls start at y = −0.3 so no seam shows at the ground.

## World Pack (`world-pack.bin`)

Little-endian; every section starts on a 4-byte boundary.

| Header field | Type |
|---|---|
| magic | 4 bytes `KGLW` |
| format version | u16 (reader refuses any other) |
| flags | u16 |
| origin lat, lon | f64 × 2 |
| mLat, mLon | f64 × 2 |
| bounds minX, minZ, maxX, maxZ | f32 × 4 |
| section count, then per section: four-char id, offset, byte length | u32, u32 × 3 |

| Section | Contents |
|---|---|
| `RING` | Collision Rings: vertices (x, z f32); per edge height f32, kind u8 (building, water, bounds), building id u32; ring table (start, count u32, hole flag) |
| `GRID` | Spatial Grid: cell size f32 (8), columns and rows u16 (250 × 250), CSR offsets u32[cells + 1], edge indices u32[] |
| `ROAD` | Road Graph: nodes (x, z f32, stable id u32); edges (a, b u32, length f32, class u8, blocked u8) |
| `SPWN` | Spawn Points: x, z, heading f32, node u32 |
| `BLDG` | Per building: stable id u32, height f32, centroid x, z f32, neutral u8 |
| `SITE` | POIs and Neutral Sites: x, z f32, kind u8, neutral u8, name index u32 |
| `STRS` | UTF-8 string table |

`packs.json` lists format version, the Raw Map Data manifest SHA-256 and, per pack, bytes and SHA-256.

## WorldQuery

| Call | Contract |
|---|---|
| `moveCircle(pos, delta, radius)` | Slides a circle along edges near the path (Spatial Grid, 3 × 3 cells), up to 4 resolve passes, each move ≤ radius ÷ 2. Returns a position never inside a ring; if the result is non-finite or inside, returns the last valid position. |
| `raycast(origin, dir, maxDist)` | 2.5D: grid DDA over cells, ray-vs-edge in x/z, a hit counts when the ray's height at the hit is below that edge's height. Returns distance, normal, kind and building id. Bounds stop rays; water does not. |
| `isBlocked(x, z, radius)` | Circle-vs-edge test plus point-in-ring (crossing number) for the inside case. |
| `spawns()` | The World Pack's Spawn Points; never at a Neutral Site. |

Actors stand on flat ground with eyes at ~1.7 m and every building is ≥ 3 m tall, so line of sight
between actors is decided in 2D. Heights matter only for shots aimed upward.

## Render Pack (`render-pack.glb`) and Ground Raster

- One GLB, 16 nodes (one per chunk), one primitive each: `POSITION` f32 world metres, `COLOR_0` normalised
  u8 in **linear** colour (Map Builder converts the sRGB palette), u16 indices. A chunk past 65,535 vertices
  is split into two primitives.
- One shared material, `KHR_materials_unlit` → `MeshBasicMaterial` with vertex colours; Baked Lighting
  supplies all shading. No lights, no shadows.
- `ground.webp`: 2048² over the Tamu Core (~1 m per pixel), sRGB, mipmaps, anisotropy up to 8, on one
  ground mesh made at runtime (two triangles plus a skirt to the fog).
- Draw calls: 16 chunks + 1 ground = 17, leaving room for the Combat Milestone within 25.
- Camera: horizontal FOV 95° (vertical FOV derived from aspect on every resize), near 0.2 m, far = fog end
  350 m; scene background = fog colour. With player radius 0.4 m the near plane's corners stay ≤ 0.34 m
  from the eye at 4:3 and wider, so walls are never clipped.
- Pixel Cap, Frame Cap and Context Resume as in AGENTS.md › Mobile budgets. On `webglcontextlost` the
  loop stops and Pause shows; after restore Three.js re-uploads from the kept arrays.

## Map Builder

Runs in this order, failing the build on any broken rule:

- Clip Raw Map Data to the Tamu Core by footprint centroid.
- Clean rings: drop the closing duplicate, repeated and collinear points, edges < 5 cm, rings < 4 m²; fix winding.
- Dedupe footprints with IoU > 0.3, keeping the larger.
- Alignment Check: shift footprints within ±10 m in 0.5 m steps; apply the best shift if it at least
  halves road length inside footprints. Map Report shows before and after.
- Stable building id: hash of the centroid rounded to 0.1 m (never the array index).
- Heights from area bands with the stable hash, plus 0.1–0.4 m jitter so roofs are never coplanar
  (DESIGN.md › Buildings). Each Landmark Override must match exactly one footprint.
- Neutral Sites: footprints containing an OSM place of worship (`amenity=place_of_worship`, or a
  `building` value such as temple, pagoda, monastery, church or mosque).
- Triangulate roofs with earcut; `earcut.deviation` > 1e-3 means repair or drop, listed in Map Report.
- Bake colours, roof shapes and Baked Lighting; write `render-pack.glb`.
- Union footprints, water and Tamu Core bounds into Collision Rings (`polygon-clipping`, coordinates snapped
  to 1 cm); close gaps < 0.8 m. Build the Spatial Grid.
- Road Graph from OSM ways split at shared nodes; an edge sampled every 1 m needs clearance ≥ 0.6 m or it
  is marked blocked.
- Spawn Points: Road Graph nodes outside rings, clearance ≥ 1.5 m, in the largest walkable region (1 m
  flood fill), heading along the road, not at a Neutral Site.
- Ground Raster: SVG of ground, water and roads by class (round joins) → `sharp` → 2048² WebP.
- Write `world-pack.bin`, `packs.json`, Map Report and the top-down PNG.

Two runs on the same Raw Map Data produce byte-identical packs; the `map` job checks it.

## PWA

- `vite-plugin-pwa` with `registerType: 'prompt'`, `cleanupOutdatedCaches: true`,
  `globPatterns: ['**/*.{js,css,html,svg,png,webp,glb,bin,json,woff2}']`,
  `maximumFileSizeToCacheInBytes: 8 * 1024 * 1024`, `globIgnores: ['404.html', 'ci/**']`,
  `clientsClaim: true`, `navigateFallbackDenylist: [/^\/ci\//]`. Other navigations, such as `/?debug=1`,
  open `index.html` offline.
- Update Prompt: Update sends skip-waiting and reloads that page on `controllerchange`; no other page or
  tab reloads on its own.
- Manifest: `name` Kuki Galhang, `short_name` KGL, `display: fullscreen`, `orientation: landscape`, icons
  192 and 512 plus maskable.
- `public/404.html` turns off Cloudflare Pages' single-page fallback.
- After the first controlled load the app asks `navigator.storage.persist()` and shows Offline Ready
  once the precache holds every pack.
