# Architecture

How Kuki Galhang fits together: modules, data flow, coordinates and the pack formats. Names follow
[GLOSSARY.md](GLOSSARY.md); module import rules are in [AGENTS.md](../AGENTS.md).

## Data flow

```text
data/raw/ (OSM + Microsoft footprints + manifest)   data/landmarks.json  data/neutral-sites.json
        │
        ▼  Map Builder — Node, offline, deterministic; runs in the CI `map` job
public/packs/  world-pack.bin · render-pack.glb · ground.webp · packs.json      (gitignored)
map-report/    map-report.md · map-top.png · map-detail.png                     (CI artefacts)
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

```text
pinned CC0 sources (tools/hd-pack/sources.json)
        │  HD Pack Builder — `npm run hd-pack`, run and committed by the `HD Pack` workflow
public/hd-pack/v2/  manifest.json · models/*.glb · textures/*.ktx2 · foliage.webp · LICENSES.txt   (committed)
        │  only when HD 3D is picked: fetch four at a time, check SHA-256, keep in the Cache API (`kgl-hd-v2`);
        │  later starts read a whole download on demand, without hashing it again
        ▼
src/render/hd ─► swaps the chunk material, ground and Player Figure of the Classic scene
```

## Modules

| Module | Owns | Runs in |
|---|---|---|
| `src/geo/` | Local projection and inverse, map areas, `signedAreaXZ`, winding and segment helpers | browser, Node, Map Builder |
| `src/world/` | World Pack format, reader and loader; `WorldQuery`: `moveCircle`, `raycast`, `isBlocked`, `spawns` | browser, Node |
| `src/sim/` | Sim Loop (fixed 60 Hz), Actors, Intent, Camera Rig, Wave Survival: Weapons, Bots and their paths | browser, Node |
| `src/render/` | WebGLRenderer, camera, fog, Render Pack and Ground Raster loading, Leaf Atlas, Street Things, Street Detail, Combat View, Viewmodel, Player Figure, CI Poses, Pixel Cap, Frame Cap, Context Resume, Graphics Mode and HD Pack loading; `hd/` holds HD 3D, a lazy chunk | browser |
| `tools/hd-pack/` | Pinned CC0 sources → HD Pack | Node (CI) |
| `src/input/` | Touch and desktop events → Intent; Floating Joystick, Edge Sprint, Look Drag, Gyro Look, Input Reset | browser |
| `src/ui/` | DOM overlays: Tap to Start, Back Guard, Pause, Settings Screen, Combat HUD, Button Layout, Scope Overlay, Minimap, Tactical Map, Objective Waypoint, health bars, full screen button, Game Sound, Debug HUD, Look Probe, Bench Walk, Wake Lock, Update Prompt, Offline Ready, Credits Screen | browser |
| `tools/map-builder/` | Raw Map Data → packs, Map Report | Node (CI) |

`src/main.ts` wires the modules together; `src/test-hooks.ts` exposes `window.__kgl` for CI.

### One frame

1. `input` turns pointer, key and motion events since the last frame into one Intent. In a Bench Walk the steering
   in `src/sim/route.ts` writes it instead, along a loop found once on the Road Graph.
2. `sim` applies the look, then runs as many fixed 60 Hz steps as the elapsed time needs (at most 5; extra
   time is dropped). Movement goes through `WorldQuery.moveCircle`; in Wave Survival each step then runs
   the fight and collects events for the Combat View, Game Sound and Combat HUD.
3. `sim` hands over the eye between the last two steps; the Camera Rig puts the camera behind the shoulder
   or at the eye, and `render` draws from there behind the Frame Cap.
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
- **Tamu Core** is x, z ∈ [−1000, 1000). Chunk column = ⌊(x + 1000) ÷ 250⌋, row = ⌊(z + 1000) ÷ 250⌋, 8 × 8.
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
| `RING` | Collision Rings: vertex and ring counts u32; vertices (x, z f32); per edge height f32, building id u32, kind u8 (building, water, bounds); ring table (start, count, hole flag u32) |
| `GRID` | Spatial Grid: cell size f32 (8), columns and rows u16 (250 × 250), edges per cell u16[cells], edge indices u16[]; the reader rebuilds the running totals. At most 65,535 ring edges |
| `ROAD` | Road Graph: nodes (x, z f32, stable id u32); edges (a, b u32, length f32, class u8, blocked u8) |
| `SPWN` | Spawn Points: x, z, heading f32 (Three.js yaw: 0 looks North, positive turns West), node u32 |
| `BLDG` | Per building: stable id u32, height f32, centroid x, z f32, neutral u8 |
| `SITE` | POIs and Neutral Sites: x, z f32, kind u8, neutral u8, name index u32 |
| `STRS` | UTF-8 string table |
| `TRNK` | Tree trunks and utility poles: x, z i16 in 1/32 m, radius u8 in cm, height u8 in dm |

`packs.json` lists format version, the Raw Map Data manifest SHA-256 and, per pack, bytes and SHA-256.

## WorldQuery

| Call | Contract |
|---|---|
| `moveCircle(from, dx, dz, radius, out?)` | Slides a circle along the edges and trunks in the cells near each move (moves ≤ radius ÷ 2, up to 4 resolve passes). A move that would cross a wall or end deeper in one stops at the last valid position; the result is never inside a ring and never further than asked. |
| `raycast(ox, oy, oz, dirX, dirY, dirZ, maxDistance, minTrunk?)` | 2.5D: grid DDA over cells, ray-vs-edge and ray-vs-trunk in x/z (only trunks of radius `minTrunk` or more; `Infinity` for none), a hit counts when the ray's height at the hit is below that edge's or trunk's height. Returns distance, normal, kind and building id (one reused object) or null. Bounds stop rays; water does not. |
| `isBlocked(x, z, radius)` | Outside the Tamu Core, closer than `radius` to an edge or trunk, or inside a ring (winding number). |
| `spawns()` | The World Pack's Spawn Points; never at a Neutral Site. |

Actors stand on flat ground with eyes at ~1.7 m and every building is ≥ 3 m tall, so line of sight
between actors is decided in 2D. Heights matter only for shots aimed upward.

## Town Cover

`src/sim/cover.ts` sets the Town Cover down after the World Pack loads, from a fixed seed, so every phone gets
the same town in both Graphics Modes. Each piece stands beside a road, at junctions, on the outskirts or on
open plots, clear of every carriageway, building, water, trunk, Spawn Point and other piece, and 30 m from
Neutral Sites. `withCover` adds each as a box-shaped Collision Ring with its own height to the World Data and
Spatial Grid before anything reads them, so `WorldQuery`, Bot paths, the Camera Rig and HD Ground all see
it. Classic draws all of it as one mesh of boxes (`render/cover-shapes.ts`); HD 3D draws the Scene Models.

## Wave Survival

`src/sim/combat.ts` holds the whole fight as plain data in fixed pools (Bots, projectiles, zones, walls,
pickups), so a step allocates nothing and runs in Node; a seeded random makes a fight replayable in tests.
`src/sim/nav.ts` gives every Road Graph node its distance to the player (Dijkstra, every 0.5 s). Sight and
shots use `WorldQuery.raycast`; smoke and Shield Walls also block them, and a Bot checks again as it fires.
The health bars ask `combat.seen`, which all three block.
The frame hands each combat event to the HUD and Game Sound once, and empties the list even when one fails.

Bots are spread over the streets rather than sent at the player:

- **Spawning.** 35–135 m from the player, never near a Neutral Site. A node 20 m or more from every other Bot
  wins first, then one out of sight, then the wanted side: about 65 % ahead of or beside where the player
  walks or faces, the rest behind.
- **Patrol.** A new Bot roams node to node at an easy pace, without doubling back where there is a choice, and
  sometimes stands at a junction. It keeps off nodes near Neutral Sites when another way is open.
- **Alert.** Seeing the player, being hurt, or hearing a shot (70 m) or a rocket, mortar or blast (100 m) sets
  a Bot hunting: it walks to the closer neighbour, and from the end of the path straight on to the player,
  then fights. One that sees the player or is hurt also
  alerts the Bots within 30 m. After 12 s with the player out of sight and past 90 m it patrols again.
- **Recycling.** A Bot more than 165 m away and out of view moves to a fresh spawn node, without counting as a
  kill or a new Bot.
- **Last Bots.** With 3 or fewer left in a wave, patrols head for the player, hunting from the end of the
  path, and recycling starts at 120 m.
In third person a shot is aimed along the crosshair line from the shoulder point, and walls close to the
muzzle are checked from the muzzle. The Camera Rig checks walls and ground first, then thick trunks alone,
easing the camera in for those instead of jumping. Free Look is an offset the Camera Rig adds to the view
alone: shots and movement keep the player's facing.

The Squad (`sim/squad.ts`) is three places in the same plain data, stepped by Combat, filled by
`start(difficulty, { squad, around, onBledOut, mission })` or later `addSquadmate`. Each Squadmate holds a
formation place off the player's flanks, clear of the strip between the camera and the aim, rounds walls by
road, takes low cover and fires bursts on Bots it sees, never on the player. With no target and a Bot within
35 m of the player it tries a fixed set of spots beside the player, at most one mate a step, and walks straight
to one with a line on it, tethered to the player; under 45 health it hides close to the player until back to 70.
The Squadmate a story cannot lose (`limit`) never goes looking. Bots fight whichever of the player and the Squad
is nearer, every third one leaning to the Squad. A Squadmate at no health is DOWN: holding REVIVE within 2.8 m
for 3 s brings it back, and `onBledOut` hears of one that bleeds out. Squad events carry their own sounds, feed
lines and tracers. Friendly blasts never hurt the Squad; Enemy Airstrikes do.

## Story Missions

`combat.start` takes an optional `mission` (`sim/combat.ts` › `Mission`) that plays in place of the waves. It
brings its own `Level` and steps with a `Field`: put an enemy at a post (`enlist`), send one elsewhere
(`redirect`), leave a pickup, bring the Squad back (`rejoin`) or add to it (`join`), announce an objective,
`win` or `lose`. Its status (phase, objective point, progress, contested, seconds, and a captive to draw) is
plain data that the Combat HUD, the Minimap, the Tactical Map, the Objective Waypoint, Game Sound and the story
scenery read. A posted enemy walks straight to its post by the post's way-points, sees no further than its post
until roused and fights about it. A `Level.volley` lets only that many enemies
fire in one moment; the waves have none.

- **Outpost** (`sim/outpost.ts`): the breach starts once the player is past the boom gate or the garrison is
  gone, reinforcements come down the north highway under the alive cap, and once all have come and few are left
  the Capture Ring can be held.
- **South Checkpoint** (`world/tamu-outpost.ts`): the compound's plan in its own coordinates round the highway.
  `withBoxes` (`world/boxes.ts`) adds its walls and props to the Collision Rings, its wire stops walking but
  not shots, its tower legs and flagpole are trunks, and `placeCover` keeps Town Cover off it. Its sandbags,
  drums, pickups and houses are Town Cover, so both Graphics Modes draw them as such.
- **Outpost Scenery** (`render/outpost.ts`): one mesh, with only the moving boom gate, flag and ring re-uploaded.
  In HD 3D the Watchtowers and crates are HD Models; in Classic, or without their files, the mesh draws them.
- **Rescue** (`sim/rescue.ts`): the player inside the walls turns the objective to the cell; the step's `use`
  while within 3 m of its door fills OPEN CELL, which opens the door's collision, `join`s DeDee with a way out
  of the cell and a 15 s bleed-out, and starts the reinforcements. Squadmates walk in the player's steps where
  a wall parts them (`Mission.trail`). The player and DeDee in the Extraction Zone win.
- **Police Station** (`world/tamu-police-compound.ts`): the compound's plan in its own coordinates, facing the
  hospital. It goes into the Collision Rings the same way; the cell door is the first box, so `createDoor`
  (`world/boxes.ts`) finds it again to open and shut it.
- **Police Scenery** (`render/police.ts`): one mesh, with only the cell door, flag and Extraction Zone moved.
  The station house is an HD Model in HD 3D; in Classic, or without its file, the mesh draws it. Both story
  sceneries are built from `render/soup.ts`.

## Render Pack (`render-pack.glb`) and Ground Raster

- One GLB with up to 64 chunk nodes `chunk-c-r` (empty squares have none), one primitive each: `POSITION` f32 world metres, `COLOR_0`
  normalised u8 RGBA, u16 indices. RGB is **linear** colour (Map Builder converts the sRGB palette); alpha
  is a surface code, with the bay coordinate along a wall, so windows and boards need no UVs
  (`SURFACE` in `src/world/format.ts`). A chunk past 65,535 vertices is split into two primitives.
- A points node `props-c-r` per chunk with props: `POSITION` (x, 0, z) and `_PROP`, four bytes each (`PROP`
  in `src/world/format.ts`). The loader builds them from a few templates and merges them into the chunk
  meshes, with u32 indices and no extra draw call. Leaves are cards with a second UV into the Leaf Atlas,
  cut out in the same shader. Street Things and Landmark Features keep a kind, a variant and a heading;
  their signs are painted on a canvas into the part of the atlas below the leaves.
- Each chunk's index holds what is always drawn first, then its Street Detail. When the camera reaches a new
  16 m square, the detail within 100 m is copied to just after the fixed part and the draw range ends there,
  so far detail costs nothing and no draw call is added.
- One shared material, `MeshBasicMaterial` with vertex colours and a surface shader added with
  `onBeforeCompile`; Baked Lighting supplies all shading. No lights, no shadow maps. Character Figures are
  built in code from tubes and ellipsoids and share one material of their own, which lights them by a fixed
  sun and turns knees and free arms by a per-vertex joint attribute, so no skeleton or model file is needed.
- `ground.webp`: 2048² over the Tamu Core (~1 m per pixel), sRGB, mipmaps, anisotropy up to 8, on one
  ground mesh made at runtime. A plain ground-coloured surround runs from the core edge out past the fog.
  Both get grain from their shader. The sky is one box drawn at the far plane after the city.
- Draw calls: at most 15 chunks in any view from a road + ground + surround + sky = 18; Wave Survival adds at
  most 7 (Bots 2, effects, the Viewmodel or the Player Figure's 2, and one for every Blob Shadow), within 25.
  The city draws at most 176k triangles from any road node at the 904 × 406 phone aspect, and a full wave
  adds about 24k. Chunks behind the camera are
  hidden by a box test as well as Three.js's sphere test, which is loose for wide, flat chunks.
- The loader checks the `glTF` and `WEBP` magic and the byte lengths in `packs.json`; a bad pack shows the
  map error screen. Three.js keeps the geometry and the image for Context Resume.
- CI Poses live in `src/render/poses.ts`; `?pose=<name>` holds one on a phone.
- Camera: horizontal FOV 95° (vertical FOV derived from aspect on every resize), near 0.2 m, far = fog end
  350 m; scene background = fog colour. With player radius 0.4 m the near plane's corners stay ≤ 0.34 m
  from the eye at 4:3 and wider, so walls are never clipped. In third person the Camera Rig keeps the camera
  0.25 m out of walls, checking 0.2 m to each side of it.
- Beyond 260 m from the player a story compound's flag stands still and it casts no shadow; only a gate, door
  or ring that changes is uploaded. The mesh stays visible, as in Classic it holds the town's cover.
- Pixel Cap, Frame Cap and Context Resume as in AGENTS.md › Mobile budgets. On `webglcontextlost` the
  loop stops and Pause shows; after restore Three.js re-uploads from the kept arrays.

## Map Builder

`npm run map` reads `data/raw/` and `data/landmarks.json`, writes the packs to `public/packs/` and the Map
Report with two top-down PNGs to `map-report/`. `npm run map:fetch` refreshes `data/raw/` first. It runs in
this order and fails the build on any broken rule:

- Footprints in the Tamu Core, by centroid. Clean rings: drop the closing duplicate, repeated and collinear
  points and edges < 5 cm, drop rings < 4 m², fix winding. A ring that crosses itself or that earcut cannot
  triangulate (`deviation` > 1e-3) is repaired by a union with itself or dropped; the Map Report counts both.
- Dedupe footprints with IoU > 0.3, keeping the larger.
- Stable building id: hash of the centroid rounded to 0.1 m (never the array index), taken before any
  alignment shift. Heights from area bands with that hash, plus 0.1–0.4 m jitter so roofs are never
  coplanar (DESIGN.md › Buildings).
- Alignment Check: road length inside footprints for shifts within ±10 m in 0.5 m steps, covered ways left
  out. The best shift is applied only if it at least halves that length. The Map Report also shows the best
  shift per quarter and compares footprints with the OSM buildings that exist, as a second opinion.
- Landmark Overrides: a point must lie in exactly one footprint; an `outline` (an OSM way) covers every
  footprint centred inside it, and a single-building override inside it wins.
- Neutral Sites: OSM places of worship and monasteries, religious `building`, `man_made`, `historic` and
  `landuse` values, and religious names in English or Myanmar, plus `data/neutral-sites.json`. A place
  with an outline flags the footprints inside it; a point flags its compound, every footprint within 25 m.
- Water: waterway lines widened by type or `width`, and water areas, with a corridor 1 m wider than the
  road cut where a road crosses.
- Collision Rings: buildings and water unioned separately (`polygon-clipping`, coordinates snapped to
  1 cm); walls < 0.8 m apart are joined by bridge polygons; the Tamu Core edge is one more ring. Every edge
  keeps the kind, height and building id of the wall under it.
- Spatial Grid over the ring edges.
- Road Graph from OSM ways, joined at shared nodes, split into edges ≤ 25 m and clipped to ±999 m. An edge
  sampled every 1 m needs 0.6 m clearance or it is marked blocked.
- Spawn Points: Road Graph nodes with a clear edge and 1.5 m clearance, in the largest walkable region (1 m
  flood fill, 0.4 m walker) and ≥ 25 m from every Neutral Site; about 40 m apart, and at least one in every
  chunk that has a road. Heading is the Three.js yaw along the clear edge that faces the town centre most.
- Write `world-pack.bin`, `packs.json`, the Map Report, the PNGs and `pick.html`: a phone page where the
  owner taps a building and names it, served beside each preview at `/ci/pick.html`.

- Render Pack: walls and roofs per building with Baked Lighting in linear vertex colours. A roof follows the
  footprint's smallest oriented box (DESIGN.md › Visual style); flat roofs are triangulated with earcut and
  every roof triangle is asserted to face up. Landmark details, doors and shop awnings are flat panels a
  few centimetres out of the wall: looks only, the World Pack keeps the plain footprint. Dashed lines lie on
  the primary road. Written with `@gltf-transform/core`.
- Props: trees and plants on a jittered grid, thicker in yards and groves, shade trees and wired poles along
  the streets; none inside a building, on a road, in water, in the market, on a Spawn Point or within 15 m
  of a Landmark Feature. Then the Landmark Features from `data/landmarks.json`, and Street Things on
  shoulders, shop fronts, the market and near water, clear of walls, water, each other and Spawn Points. The
  World Pack keeps their solid parts as circles.
- Ground Raster: SVG of ground patches, packed earth around buildings, water, verges, shoulders and roads
  by class, then the shadows of buildings and props → `sharp` → 2048² WebP.

Two runs on the same Raw Map Data produce byte-identical packs; the `map` job checks it.

## HD 3D

HD 3D is the default Graphics Mode; `?hd=0`, or Classic picked in Settings, turns it off. The start loads
the Classic city, then the HD Pack (from the Cache API, else the network, under a progress bar), and
`src/render/hd` upgrades the scene once, compiling its shaders before play. If the pack cannot load, or the
phone cannot draw float render targets, the game says so and stays Classic. Changing the Graphics Mode
reloads the page.

The manifest kept with a whole download is taken at once when the same build checked it, and the network's is
looked at behind; after an app update it is fetched first. Offline, the kept one stands but keeps its old build
and any pending check, so the next online start fetches the new list. While every required file is in the cache
and the list is unchanged, nothing is read or hashed up front; a missing optional model, or a file cut short, is
fetched as it is read. A newer manifest, or a failed start of HD 3D, makes the next load check every file.

On the Home Lobby's idle frames HD 3D makes the Bots' posing figures ahead and sorts the shadow casters round
the start points, one of each a frame; the starting Weapons are read and uploaded at startup.

- **Compression.** Models are packed with meshopt and their vertices quantized; textures are KTX2 (UASTC,
  Zstandard), which the GPU keeps compressed, except the Weapons' JPEGs and the foliage atlas. `hd/loader.ts`
  holds the one `GLTFLoader` and `KTX2Loader`, with the Basis transcoder from `public/basis/`, precached, and
  turns still models' vertices back into floats. Once the start has read the pack, its bytes are let go; a
  Weapon or character asked for later is read from the Cache API.

- **Surfaces.** Chunk meshes get byte normals and a `MeshStandardMaterial` that picks one PBR layer per
  Surface Code; walls darken where they meet the ground, windows and zinc roofs mirror the sky. The Ground
  Raster mesh gives way to one plane whose 2048² road, earth and water mask is drawn from the World Pack, the
  stream rippling with time.
- **Light and frame.** A sun with a 2048² texel-snapped shadow map over 64 m, a sky fill, and a `PMREMGenerator`
  environment of the golden sky (baked again after Context Resume). `hd/post.ts` draws into a half-float MSAA
  target, blurs what is brighter than white at half and quarter size, adds it back and tone maps with ACES.
  So the canvas is multisampled only in Classic; if HD 3D fails to load, the page loads once more as Classic.
  Materials are built behind the loading screen, with `compileAsync` where the GPU links in parallel.
- **Models.** As the city loads, Street Things and trees that a model replaces are marked with an `anchor`
  attribute (`render/swap.ts`). Within reach of a shared centre the HD material folds them away, and
  `hd/things.ts` draws instanced models on the same spots, lighter `_far` copies past 40 m; Shield Walls are
  the blast shield, or sandbags without it. `hd/grass.ts` places instanced tufts around the camera from the
  ground mask, none on the paving of the story compounds. Into the sun's shadow map go only the instances that can reach it (`hd/sun.ts` › `reaches`).
- **Scene Models** (`hd/models.ts`) are the owner's models in `models/gear/`, `air/`, `props/`, `vehicles/`
  and `world/`: one mesh and one base colour map each, front towards +x and standing on y = 0. `hd/gear.ts`
  draws the loot, fighter jet and UAV; `hd/things.ts` draws the Town Cover, each kind within its own reach
  with a lighter copy farther off, and puts the trees and motorbike in the place of the pack's. A missing
  file shows the boxes or the pack's simple model, and those files are optional to the HD Pack download.
  A model download that fails is tried once more in the same load, for these and the ones below.
- **Characters and Weapons.** The chosen Playable Character (`hd/character.ts`) replaces the Player Figure
  and hides the Blob Shadows; choosing another loads it and frees the last one's GPU buffers and textures.
  The other three are read for the Squad (`hd/squad.ts`), posed by the same Mixamo Rig. Their weapons,
  copies of the pack's simple M4 rifle, are one instanced mesh; their shadows are round ones; and a mate beyond the sides of the
  screen is not drawn. Until a model is read, or without it, the Classic figure stands in.
  Character models (`models/characters/`) share one Mixamo skeleton of 65 joints (DeDee's file carries one
  more, `neutral_bone`, which no vertex uses) and have no clips, so the
  Mixamo Rig (`hd/mixamo.ts`) poses them: two-bone IK for the legs along the way walked and for both hands
  on the Weapon, which rides the right hand, and turns of the spine and head. If a model is missing or broken, the CC0 HD Soldier (`hd/soldier.ts`), posed
  over its own clips, stands in; those files are optional to the HD Pack download.
- **Weapon Models** (`hd/arsenal.ts`). One table gives each Weapon and throwable its real length, the way
  its muzzle points in the file, and where its grip, muzzle, other hand and sights are. A model is read and
  fitted on first use: scaled, turned to −z and moved so the grip is at the origin. The last three held stay
  on the GPU with their 1024 px textures, so switching back uploads nothing; the longest unheld is freed as
  soon as a new one is read, and one that fails to load is tried again later, waiting longer each time. The Viewmodel puts it where the boxes
  were, with lit hands refitted to its fore-end, aims down its own sights and starts tracers and flashes at
  its muzzle; the player's figure holds the same one, and sets the Mortar down on the ground ahead. Bots'
  Weapons (by kind, riflemen by Bot Variant) and the throwables in flight (`hd/thrown.ts`) are copies with
  256 px textures, one instanced draw each. A Weapon without a file, or with a broken one, shows the pack's
  simple model, and a throwable its Classic one.
- **HD Bots** (`hd/crowd.ts`) replace the Classic Bots with one `InstancedMesh` per Bot Variant: each Bot has
  its own `SkeletonUtils` copy of the skeleton, sharing geometry and textures, its bone matrices one row of a
  float `DataTexture` that the patched model material skins from, and each Weapon carried is one more
  instanced mesh placed from each right hand. The 6 nearest Bots in view within 40 m cast sun shadows; the
  others get a round shadow from another instanced mesh, and past 20 m a variant's rifleman carries the
  pack's simple rifle instead of its Weapon Model. The sim gives each new Bot the variant fewest Bots in play wear,
  without touching its random numbers.
- **Effects.** A point light flashes at the muzzle or blast (`hd/flash.ts`). Muzzle flames (`muzzle-flame.ts`,
  both modes), tracers and blasts are fire-coloured and partly cover what is behind, so they stay orange; HD 3D
  draws them only a little brighter than white, since the tone mapping turns anything brighter into white, and
  adds dust where shots strike.
- **Shadow Casters** copy the near chunk triangles into the shadow pass, reading each index as built so
  Street Detail casts too, and leaving out the anchored ones the models replace.

## PWA

- `vite-plugin-pwa` with `registerType: 'prompt'`, `cleanupOutdatedCaches: true`,
  `globPatterns: ['**/*.{js,css,html,svg,png,webp,glb,bin,json,woff2}']`,
  `maximumFileSizeToCacheInBytes: 8 * 1024 * 1024`, `globIgnores: ['404.html', 'ci/**', 'hd-pack/**']`
  (the HD 3D code is precached; its assets are not),
  `clientsClaim: true`, `navigateFallbackDenylist: [/^\/ci\//]`. Other navigations, such as `/?debug=1`,
  open `index.html` offline.
- Update Prompt: the page looks for a new version on load and each time it comes back into view. Applying it
  sends skip-waiting and reloads once on `controllerchange`. On the Home Lobby that happens by itself; during
  play and Pause only the Update tap does it, and otherwise the return to the lobby.
- `public/_headers` (Cloudflare Pages): `sw.js`, the app shell and the manifest revalidate; `/assets/*` is
  immutable for a year.
- Manifest: `name` Kuki Galhang, `short_name` KGL, `display: fullscreen`, `orientation: landscape`, icons
  192 and 512 plus maskable.
- `public/404.html` turns off Cloudflare Pages' single-page fallback.
- After the first controlled load the app asks `navigator.storage.persist()` and shows Offline Ready
  once the precache holds every pack.
