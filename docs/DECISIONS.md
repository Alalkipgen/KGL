# Decisions

Decisions in force, by topic: what, why and when. They are the owner's. A change to a decision is a new
line here in the same pull request as the code; replaced lines stay in git history. Names follow
[GLOSSARY.md](GLOSSARY.md).

## Product

- **Identity.** App title Kuki Galhang, short name KGL, repository `Alalkipgen/KGL`. (2026-12-28)
- **Offline-first PWA.** After one online visit the game runs with no network. Android Chrome is the
  primary target, iOS Safari secondary; landscape only. Why: players on unstable or costly mobile data.
  (2026-12-28)
- **Third person by default.** The camera sits over the right shoulder and the player sees their own figure;
  "First person view" in the Settings Screen keeps first person, and a Scope is always looked through in first
  person. Why: the owner's call, after popular phone shooters. (2026-12-28)
- **Battle modes.** Wave Survival on Easy, Normal or Hard, beside Free Walk. It ships while Walk-Test
  checks are still open, by the owner's call; the Exit Criteria still apply, during a full wave too.
  (2026-12-28)
- **Fictional enemy.** Bots are a made-up faction: no real army or armed group, flag, emblem or uniform,
  and the enemy jet carries no mark. Enemy Airstrikes never fall near a Neutral Site. Why: a public game
  set in a real town. (2026-12-28)
- **Popular battle games** give ideas for mechanics and HUD layout only (Scopes, finger grips, streaks);
  never their code, art, sounds or names. Why: their work is theirs. (2026-12-28)
- **Neutral Sites.** Religious buildings appear as they are but are never a spawn, bot target, objective
  or Story Missions target. Why: respect for real places of worship in a real town. (2026-12-28)
- **Finding Neutral Sites.** Religious OSM tags and names (English or Myanmar) and the hand list. A point
  protects its compound, every building within 25 m; no Spawn Point within 25 m of any of them. Why:
  OpenStreetMap often maps a monastery as a bare point, or misses it, and a compound has several buildings.
  (2026-12-28)

## Workflow

- **Phone-only development.** Phone, AI coding agents and GitHub Actions; no laptop. Every change branches
  from `main` as `work/<slug>`, passes CI and is checked on a Cloudflare Pages preview deployed from the
  `dist/` CI tested. Cloudflare's own Git build stays off. Why: test what ships. (2026-12-28)
- **Feature Names only.** No phase, gate, step, task, PR or decision numbers in commits, comments, file
  names, branch names, PR text or docs; the Label Check enforces it on every push and pull request. Why:
  numbers go stale and mean nothing to the next agent; names stay true. (2026-12-28)

## Map data and licensing

- **Heights the owner knows.** Market and hospital buildings are one storey (the market with tall pitched
  roofs), school buildings at most two. Why: the area-based guess made big sheds and halls too tall.
  (2026-12-28)
- **Area.** Tamu Core, 2 × 2 km centred on 24.2157, 94.3041, playable; Raw Map Data clipped to the Tamu
  City Box (S 24.1889, W 94.2914, N 24.2361, E 94.3234). (2026-12-28)
- **Sources.** OpenStreetMap roads, waterways and POIs; Microsoft Global ML Building Footprints, QuadKey
  132022310. The whole Tamu City Box lies inside that one level-9 tile, so no neighbour tile is needed.
  (2026-12-28)
- **Places of worship OpenStreetMap misses.** Listed by hand in `data/neutral-sites.json`, each with its
  source: Overture Maps places (Meta, CDLA-Permissive-2.0) or the owner's knowledge. Google Maps and Google
  Earth are used only to check the map, never to copy data. Why: Neutral Sites must cover every faith, and
  Google's terms forbid building datasets from its maps. (2026-12-28)
- **Raw subset committed.** `data/raw/` holds the clipped subset and a manifest (source, date, SHA-256).
  Map Builder's `--fetch` refreshes it on request only; CI never calls Overpass. Why: reproducible builds
  without rate limits. (2026-12-28)
- **Overpass mirrors.** `--fetch` tries three public Overpass servers, twice. Why: any one of them is often
  busy. (2026-12-28)
- **Map packs are built, not committed.** CI runs Map Builder; packs are deterministic. Why: no binary
  churn in git history. (2026-12-28)
- **ODbL.** The Credits Screen, available offline, credits © OpenStreetMap contributors and Microsoft
  Global ML Building Footprints, both ODbL. The packs are a derived database offered under ODbL; this
  public repository's `data/raw/` and Map Builder recreate them. (2026-12-28)
- **Heights.** No source has heights: storeys come from area bands with a stable hash, plus jitter;
  Landmark Overrides win and must each match exactly one footprint. (2026-12-28)

## Architecture

- **One projection.** WGS84 local tangent plane at the origin in `src/geo/`, shared by Map Builder and
  the app; 1 unit = 1 m, X = East, −Z = North, Y = Up; one winding convention. Why: the equator constants
  of earlier drafts were off by up to 5 m at the city edge. (2026-12-28)
- **World and render split.** `world-pack.bin` (versioned binary) feeds `WorldQuery`;
  `render-pack.glb` feeds the renderer only. `src/world` and `src/sim` never import the Three.js scene
  graph and run in Node. Why: collision, shooting and Bots must not depend on render meshes, and Node
  tests need no GPU. (2026-12-28)
- **Unioned Collision Rings, 8 m Spatial Grid, 2.5D raycast.** Why: union removes the overlaps and
  inner edges of machine-made footprints that snag a sliding circle; grid DDA is cheap enough for every
  Bot's line of sight. (2026-12-28)
- **16-bit Spatial Grid.** The World Pack stores edges per cell and edge indices as u16, so at most 65,535
  ring edges. Why: with u32 the Tamu pack is about 1.1 MB, over its 1 MB budget; it has about 24,000 edges.
  (2026-12-28)
- **Flat world.** y = 0 everywhere; no terrain, interiors, roofs or stairs, and a jump is a hop in place
  over nothing. (2026-12-28)
- **Trunks as circles.** Trees, plants and poles block the player and stop shots and sight, kept in the World
  Pack as 6-byte circles of their own rather than as Collision Rings. Why: thousands of small rings would
  overflow the 16-bit Spatial Grid and the pack budget; circles add about 40 KB. Leaves and wires stay
  see-through to the game. (2026-12-28)
- **Peek moves the head, not the body.** Shots, throws and Bot sight start at the head; movement and blasts
  use the body. Why: peeking round a corner is only worth it if the body stays in cover. (2026-12-28)
- **Third-person aim.** Shots go where the crosshair points, on a line from the shoulder, but a wall within
  5 m of the muzzle takes them, and a rocket flies from the muzzle. Thick trees ease the camera in smoothly,
  poles do not. Why: what the crosshair covers gets hit, nothing is shot through the wall beside the player,
  and a tree never fills the view or makes it jump. (2026-12-28)
- **Fixed 60 Hz Sim Loop** over plain-data actors shared by the player and Bots. (2026-12-28)

## Rendering

- **Unlit, baked (Classic).** `KHR_materials_unlit` with Baked Lighting in linear vertex colours and fog;
  no lights, shadows or PBR. Why: the cheapest fragment shader on mid-range GPUs. (2026-12-28) HD 3D below
  supersedes this for HD 3D only. (2026-12-29)
- **Procedural surfaces.** Windows, boards, corrugation, stains, grain and the sky come from shader code,
  keyed by a surface code in vertex alpha; shadows are painted into the Ground Raster. MSAA is on. Why: the
  city looks far more real with no textures, no shadow maps and a few kilobytes of code. (2026-12-28)
- **Props expanded at load.** The Render Pack holds 16 bytes per tree, plant or pole; the game builds the
  geometry from templates and merges it into the chunk meshes. Why: thousands of
  trees as stored geometry would blow the pack budget, and merging keeps the draw calls. (2026-12-28)
- **Render Pack ≤ 4 MB,** up from 3 MB. Why: doors, shop awnings, gable ends and road paint bring it to
  about 3.7 MB; the precache stays under 7 MB. (2026-12-28)
- **Ground Raster.** Ground, roads and water are one 2048² image, not road meshes. Why: no z-fighting at
  junctions or with the ground, one draw call, and the Minimap for free. (2026-12-28)
- **Chunks of 250 m, all loaded at start.** Why: the whole Tamu Core is a few MB; chunks exist for
  frustum culling and u16 indices, not streaming. 500 m chunks drew up to 235k triangles in one view (204k
  in a Bench Walk), over the 200k budget; 250 m chunks draw at most 113k for 6 more draw calls and 47 KB
  more pack. Props stay as detailed. A box test hides the chunks behind the camera that the
  bounding-sphere test keeps. Spawn Point coverage stays per 500 m square. (2026-12-28)
- **Leaf cards.** Trees and plants are flat cards cut from the Leaf Atlas, drawn in code at start, with
  alpha discard rather than blending. Why: round blobs looked like blocks; cards look like leaves with no
  download and no sorting. (2026-12-28)
- **Street Things from code.** Vehicles, stalls, signs and Landmark Features are a few boxes each, built in
  code and merged into the chunk meshes; painted signs share the Leaf Atlas. Signs carry made-up names, never
  a real brand. Why: a lived-in street within the draw call and pack budgets. (2026-12-29)
- **Street Detail near the camera only.** Street Things and Eaves are drawn within 100 m, by ending each
  chunk's draw range; Landmark Features always. Why: without it the market drew well over 200k
  triangles. (2026-12-29)
- **Weapons, Bots and the player built in code,** instanced or batched: at most 6 more draw calls, the
  player's figure 2 of them in place of the Viewmodel. Why: no model downloads. (2026-12-29) In HD 3D the
  player's figure and the Bots are HD Soldiers instead. (2026-12-29)
- **Scopes** narrow the camera's FOV by their magnification; the Viewmodel is hidden from 2× up.
  (2026-12-28)
- **Camera.** Horizontal FOV 95°, near 0.2 m, far = fog end. Why: no fisheye on 20:9 screens, depth
  precision for distant roofs, and a near plane inside the 0.4 m player radius. (2026-12-28)
- **Pixel Cap ~1 MP, Frame Cap 60 fps,** set on start, resize and rotation only; no dynamic resolution.
  Why: predictable cost and no reallocation during play. (2026-12-28)
- **Draw calls ≤ 25.** (2026-12-28)
- **Context Resume.** On WebGL context loss the game pauses; buffers keep their CPU copies so restore
  redraws. (2026-12-28)

## HD 3D

- **HD 3D beside Classic.** A second, opt-in Graphics Mode tests whether KGL can reach the look of modern
  mobile shooters; Classic stays the default, precached and unchanged, for low-end phones. For HD 3D only,
  this supersedes "Unlit, baked", the code-built player figure, the code-only surfaces without textures and
  the "shadows, PBR or real-time lights" line under Not being built. Why: the owner judges the look on a
  phone before more is invested. (2026-12-29)
- **HD Pack, opt-in.** Models and textures live in `public/hd-pack/v1/`, left out of the precache and
  downloaded only when the player picks HD 3D (or `?hd=1`) into the Cache API, each file checked against
  the manifest's SHA-256. At most 15 MB in all and 8 MiB per file, checked by `check-build`; the 7 MB
  precache limit is unchanged. Why: Classic players download nothing extra, and HD 3D still runs offline.
  (2026-12-29)
- **Real CC0 assets, not code-built people, in HD 3D.** A rigged humanoid soldier and a rifle by Quaternius and PBR
  texture sets (colour, normal, roughness at 512 px) from ambientCG, all CC0, credited on the Credits Screen
  and in the pack's LICENSES.txt. Sources are pinned by SHA-256. Poly Pizza refuses CI runners, so the
  soldier is read from a pinned GitHub mirror of the same file and the 74 KB rifle is kept in the repository
  as base64. No Draco. (2026-12-29)
- **The HD Pack is committed.** The `HD Pack` workflow builds it from the pinned sources when the builder
  changes and commits the result. Why: builds never depend on third-party hosts, and the sources change
  rarely. (2026-12-29)
- **Sun and shadows.** `MeshStandardMaterial`, one warm `DirectionalLight` with a `HemisphereLight`, a
  1024² `PCFShadowMap` over 56 m that follows the view, flat shading on the chunks (they carry no normals)
  and no tone mapping, so the sky's horizon still meets the fog. Baked wall shade is taken out, and the
  ground is its own PBR plane with a road and yard mask instead of the Ground Raster, so nothing is shaded
  twice. Why: PCF soft shadows are gone from the pinned `three`. (2026-12-29)
- **Shadow Casters.** Only the chunk triangles near the player are copied into the shadow pass. Why: casting
  whole 250 m chunks would double the triangles drawn. (2026-12-29)
- **HD Bots.** In HD 3D each Bot is a lighter copy (about 1,800 triangles) of the HD Soldier with its rifle
  merged in: khaki, with orange helmet and arm bands like the Classic Bots and a face in place of the visor. All
  of them are one instanced draw, each Bot's bone matrices a row of a float texture, posed by the HD
  Soldier's own code; Bots out of view are skipped and far ones posed every second or fourth frame. A round
  soft shadow lies under each instead of a sun shadow, and they show a little of their colour even in shade.
  Why: the owner found box Bots unlike people; draw calls stay ≤ 25 and triangles ≤ 200k with the shadow
  pass counted. (2026-12-29)

## Input and UI

- **`pointerId` routing** with a Floating Joystick ≥ 32 dp from edges, Edge Sprint, Look Drag and Input
  Reset on `pointercancel`, `lostpointercapture`, `blur`, `visibilitychange`; Desktop Controls with WASD
  and Pointer Lock. Why: Android edge gestures and cancelled pointers otherwise exit the game or leave the
  player running. (2026-12-28)
- **Tap to Start** owns fullscreen, orientation lock and the Back Guard `pushState`. Why: browsers grant
  them only inside a user gesture. (2026-12-28)
- **Debug HUD** is built in (`?debug=1`, 4 Hz) with no external console from a CDN and no IndexedDB
  logger; errors stay in memory. Why: offline-first and nothing extra to maintain. (2026-12-28)
- **Bench Walk** (`?bench=1`) is a 90 s scripted walk; results leave the phone only when the owner taps
  Copy JSON and pastes them. No telemetry. (2026-12-28)

- **Button Layout** kept on the phone as offsets from the standard places, with two, three and four finger
  grips. Why: players hold the phone in their own way. (2026-12-28)
- **Synthesised Game Sound** with WebAudio, no sound files. Why: nothing to download or license.
  (2026-12-28)
- **Gyro Look is optional** and off until picked. It reads `devicemotion` rotation rates, which Android
  Chrome delivers over HTTPS without asking. Why: fine aiming without lifting a thumb; a player who does
  not want the view to move with the phone sees no change. (2026-12-28)

## PWA and hosting

- **Cloudflare Pages.** `registerType: 'prompt'` (an update never reloads mid-game),
  `navigator.storage.persist()`, `public/404.html` (no single-page fallback for missing packs), Workbox
  `globPatterns` that include every pack type. (2026-12-28)
- **The first visit is controlled** (`clientsClaim`), so Offline Ready shows without a reload. `404.html`
  stays out of the precache: Cloudflare Pages redirects it and it is only needed online. (2026-12-28)
- **Preview Deploy per pull request,** production from `main`, to the Pages project `kuki-galhang` unless
  the `CLOUDFLARE_PAGES_PROJECT` repository variable names another. Without the two Cloudflare secrets the
  job warns and skips. Why: a missing secret must not hide the other results. (2026-12-28)

## Look

- **Character Figures are built in code** for Classic and stand on a soft round Blob Shadow, a flat disc and not a
  shadow map; no model files or skeletons. Why: the owner wants people that read as solid 3D, within the
  size and draw-call budgets. (2026-12-29)

## Roadmap

- **Walk-Test Milestone first,** as four branches: `work/scaffold-pwa` → `work/tamu-world-pack` →
  `work/tamu-render-pack` → `work/player-controls-collision`, then the real-phone Walk-Test Exit Criteria.
  (2026-12-28)
- **Combat Milestone = Wave Survival:** solo vs Bots spawning on Road Graph nodes 35–120 m from the player;
  no Ally AI. (2026-12-28)
- **Expansion Milestone later:** Story Missions (3–5 JSON missions with Radio Text, no 3D cutscenes) and
  optional Room Code Multiplayer on Cloudflare Durable Objects over WebSockets. Why not WebRTC
  peer-to-peer: Myanmar 4G is behind carrier-grade NAT, so direct connections fail without a relay
  anyway. (2026-12-28)

## Dependencies

- **App:** `three`, `vite`, `vite-plugin-pwa` (with `workbox-window`), TypeScript.
- **Map Builder:** `earcut`, `polygon-clipping`, `sharp`, `@gltf-transform/core`.
- **HD Pack Builder:** `@gltf-transform/core` and `sharp`, both already in use, `meshoptimizer` to lighten
  the HD Bots' copies, and the system `unzip` of the CI runner. (2026-12-29)
- **Tests and delivery:** `vitest`, `@playwright/test`, `wrangler`.
- **Tooling.** `@types/three` and `@types/node` for type-checking; `eslint` with `typescript-eslint` for
  the module import rules; `workbox-build` as `vite-plugin-pwa`'s required peer. TypeScript stays on 6.0
  because `typescript-eslint` does not support 7 yet. (2026-12-28)
- Anything else needs a line here first. (2026-12-28)

## Not being built

Terrain and elevation; enterable buildings or roofs; chunk streaming;
quantised or Draco geometry; logarithmic depth; shadows, PBR or real-time lights outside HD 3D;
`three-mesh-bvh`;
navmesh; an ECS framework; dynamic resolution; a CDN console such as eruda; an IndexedDB logger;
telemetry, analytics or accounts; Ally AI; 3D cutscenes; WebRTC peer-to-peer; Lighthouse PWA audits
(removed from Lighthouse). (2026-12-28)
