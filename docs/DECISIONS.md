# Decisions

Decisions in force, by topic: what, why and when. They are the owner's. A change to a decision is a new
line here in the same pull request as the code; replaced lines stay in git history. Names follow
[GLOSSARY.md](GLOSSARY.md).

## Product

- **Identity.** App title Kuki Galhang, short name KGL, repository `Alalkipgen/KGL`. (2026-12-28)
- **Offline-first PWA.** After one online visit the game runs with no network. Android Chrome is the
  primary target, iOS Safari secondary; landscape only. Why: players on unstable or costly mobile data.
  (2026-12-28)
- **Modern phones first.** KGL targets mid-to-high phones (Redmi Note 13 Pro+, iPhone 12 and newer) and
  desktop browsers, and HD 3D is the default Graphics Mode; Classic stays for low-spec phones. Why: the
  owner's call: the look is no longer held back for the weakest phones. (2026-12-29)
- **Third person by default.** The camera sits over the right shoulder and the player sees their own figure;
  "First person view" in the Settings Screen keeps first person, and a Scope is always looked through in first
  person. Why: the owner's call, after popular phone shooters. (2026-12-28)
- **Battle modes.** Wave Survival on Easy, Normal or Hard, beside Free Walk. It ships while Walk-Test
  checks are still open, by the owner's call; the Exit Criteria still apply, during a full wave too.
  (2026-12-28)
- **Squad.** The three Playable Characters the player did not pick fight beside them in Wave Survival and Story
  Missions, with no friendly fire; Free Walk has none. A DOWN Squadmate bleeds out in 20 s (15 s on Hard) unless the player
  holds REVIVE beside it for 3 s, which puts it back at 60 health; one that bled out rejoins at the next wave, or at a Story Mission's next objective.
  Their fire is light, so the player still has to fight. Why: the owner's call, a team to
  fight with. (2026-12-31)
- **Mode Tabs.** Battle, Outpost and Rescue above the modes on the Home Lobby; Story Missions offer Easy, Normal
  and Hard without Free Walk. Why: the owner's call, stories beside the waves. (2026-12-31)
- **Outpost.** 14 to 16 enemies hold the South Checkpoint; breaching the boom gate brings 11 to 14 more down the
  highway, with never more than 16, 17 or 18 alive on Easy, Normal or Hard and at most 3, 4 or 5 firing in one
  moment. Holding the Capture Ring for 22 s with no enemy inside takes the flag. Why: the owner's call; without
  the volley limit a garrison this size cut down a player in the open within seconds. (2026-12-31)
- **Rescue.** DeDee is held in the Police Station's Lockup, so her card says CAPTIVE on the Rescue tab and the
  last other pick takes over. 12 to 16 guards hold the compound; holding OPEN CELL for 3 s frees her, she
  fights beside the Squad, and 10 to 14 reinforcements come down the road with never more than 18 alive. Both
  player and DeDee in the Extraction Zone wins; the player down, or DeDee left DOWN for 15 s, fails. Why: the
  owner's call, a rescue the whole Squad plays out. (2026-12-31)
- **Story Missions are code.** Each story is a small director in `src/sim/` that Combat hands its Bots and
  pickups to, in place of the waves; JSON missions and Radio Text wait. Why: stories need their own phases, and
  one director per story is simpler than a mission format. (2026-12-31)
- **South Checkpoint.** A compound beside the welcome sign, in every mode, built from the HD Pack's Town Cover,
  houses and trees, the owner's Watchtower and parts drawn in code; Town Cover keeps clear of it. Why: the
  owner's call, a hybrid compound that reuses the models already downloaded. (2026-12-31)
- **Police Station.** A compound across from Tamu General Hospital, beside B.E.H.S (1), in every mode: the
  owner's station house model, the Watchtower, Town Cover and the walls, gate sign, Lockup and flag drawn in
  code, laid out as the owner's mockup. Why: the owner's call, a place every player knows. (2026-12-31)
- **Light Squadmates in HD 3D.** Each Squadmate is its Playable Character, but casts a round shadow instead of
  a sun shadow, and the three rifles are the pack's simple one in one instanced call. Why: with sun shadows
  and three owner rifles a fight passed 500k triangles and 60 draw calls; the maps, shadow map and render
  size stay as they were. (2026-12-31)
- **Fuller streets.** Up to 24 Bots at once, spaced 20 m apart where the roads allow, with up to 10, 14 or
  20 alive on Easy, Normal or Hard; only the 6 nearest cast a real shadow in HD 3D, and Bots farther than 20 m
  carry the pack's simple rifle there. Why: the owner wants the streets to feel fuller, and 20 alive with every
  near Bot's shadow and Weapon Model passed the HD triangle budget. (2026-12-30)
- **Bots across the town.** Bots appear spread around the player, mostly ahead, patrol the streets and hunt
  only once they see or hear the player; ones left far behind move back round the player. Why: the owner's
  call, to run into Bots anywhere in Tamu rather than meet them in one crowd. (2026-12-29)
- **Bot Variants.** In HD 3D, Bots wear one of three models the owner supplied, named after the armed groups
  SAC, PLA and NSCN. They fight alike, no group name appears on screen, and the models carry no flag or
  emblem; the enemy jet carries no mark and Enemy Airstrikes never fall near a Neutral Site. This replaces
  the made-up faction of 2026-12-28. Why: the owner's call. (2026-12-30)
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
  code and merged into the chunk meshes; painted signs share the Leaf Atlas. Why: a lived-in street within the
  draw call and pack budgets. (2026-12-29)
- **Tamu shop signs.** Shop boards carry the 41 Tamu shop names the owner listed, with no logo, face or
  number plate, and no name repeats within 45 m where another can stand in. Why: the owner's call, so the
  streets read as Tamu; it replaces the made-up names. (2026-12-30)
- **Home Lobby over the live street.** The start screen shows the player's figure on the market street, with
  the title, status, Character Select and mode in the four corners, and adds no precached image. Why: the
  owner's design. (2026-12-30)
- **Street Detail near the camera only.** Street Things and Eaves are drawn within 100 m, by ending each
  chunk's draw range; Landmark Features always. Why: without it the market drew well over 200k
  triangles. (2026-12-29)
- **Weapons, Bots and the player built in code,** instanced or batched: at most 6 more draw calls, the
  player's figure 2 of them in place of the Viewmodel. Why: no model downloads. (2026-12-29) In HD 3D the
  player's figure and the Bots are HD Soldiers instead. (2026-12-29) Since then, the owner's character
  models where they load. (2026-12-30)
- **Scopes** narrow the camera's FOV by their magnification; the Viewmodel is hidden from 2× up.
  (2026-12-28)
- **Camera.** Horizontal FOV 95°, near 0.2 m, far = fog end. Why: no fisheye on 20:9 screens, depth
  precision for distant roofs, and a near plane inside the 0.4 m player radius. (2026-12-28)
- **Pixel Cap ~1 MP, Frame Cap 60 fps,** set on start, resize and rotation only; no dynamic resolution.
  Why: predictable cost and no reallocation during play. (2026-12-28)
- **Even frame pacing.** The Frame Cap measures the screen's vsync and draws every n-th one, the fewest that
  stay at or under the cap: 60 Hz draws 60, 90 Hz 45, 120 Hz 60 and 144 Hz 48; the Home Lobby, which only
  idles, draws 30. Why: a time-based 60 on a 90 Hz screen alternates 11 and 22 ms frames, which looks like
  stutter, and drawing all 90 would cost battery and heat. (2026-12-31)
- **Draw calls ≤ 25** in Classic; HD 3D has its own budgets (HD 3D below). (2026-12-29)
- **Context Resume.** On WebGL context loss the game pauses; buffers keep their CPU copies so restore
  redraws. (2026-12-28)

## HD 3D

- **HD 3D is the default.** On the first open the HD Pack downloads with a progress bar into the Cache API,
  and HD 3D runs offline from then on. Classic, precached and unchanged, is a fallback in Settings › Graphics;
  only a Classic picked there is kept. A phone without float render targets, or a download that fails, draws
  Classic and says so. For HD 3D only, this supersedes "Unlit, baked", the code-built player figure and
  street boxes, the code-only surfaces without textures and the "shadows, PBR or real-time lights" line under
  Not being built. Why: the owner wants the cinematic look for everyone with a modern phone. (2026-12-29)
- **HD Pack.** Models and textures live in `public/hd-pack/v2/`, left out of the precache and fetched into the
  Cache API, each file checked against the manifest's SHA-256. At most 60 MB in all, each file under 25 MiB
  (Cloudflare Pages Free) and its textures at most 215 MB on the GPU, checked by `check-build`; the 7 MB
  precache limit is unchanged. Textures, shadow map and HDR targets together stay under 250 MB, so iPhone
  Safari does not close the tab. Why: room for real assets without a slow start or a crash. (2026-12-29)
- **Texture budget raised for the characters.** From 150 to 175 MB decoded: the chosen Playable Character
  and the three Bot Variants each keep 1024 px colour, normal and roughness maps, about 17 MB apiece; only
  one Playable Character is on the GPU at a time. Why: the owner wants their full detail; halving the maps
  would save about 50 MB if an iPhone runs short. (2026-12-30) Since then the Squad keeps all four Playable
  Characters on the GPU, within the 215 MB limit. (2026-12-31)
- **The owner's Weapon Models.** HD 3D shows the Weapon and throwable models the owner made with Tripo3D,
  not CC0, cut by the HD Pack Builder to about 2,500 triangles for side arms and the knife, 5,000 for long
  Weapons and 1,400 for throwables, with 1024 px textures on firearms and 512 px on throwables. A model
  exported in parts is joined into one mesh with one texture atlas and keeps about 12,000 triangles, as it
  tears below that. A Weapon without a model keeps the pack's simple one. Why: the owner wants their own
  Weapons in hand. (2026-12-30)
- **Texture budget raised for the Weapon Models.** From 175 to 200 MB decoded: the Weapon in hand keeps
  1024 px maps, about 17 MB, and the Bots' Weapons and throwables 256 px copies, about 1 MB each. Why: the
  held Weapon fills the view; dropping it to 512 px would give back about 13 MB if an iPhone runs short.
  (2026-12-30)
- **Town Cover is set down at start, not by Map Builder.** A seeded draw places it over the World Pack's
  roads and adds its boxes to the Collision Rings, the same in both Graphics Modes. Why: no map rebuild, the
  mapped buildings stay as surveyed, and the layout changes with one constant. (2026-12-30)
- **The owner's Scene Models.** HD 3D shows the owner's loot, shield, aircraft, cover, vehicle, house and
  tree models, not CC0, each cut to one mesh of 1,400 to 7,000 triangles with only its base colour map, at
  512 px, or 256 px for small things. The banana tree's colour map is repainted leaf green. Why: the owner
  wants their own town; normal and roughness maps at 1024 px would need about 280 MB more than a phone has.
  (2026-12-30)
- **Texture budget raised for the Scene Models.** From 200 to 215 MB decoded, their colour maps taking about
  17 MB. Why: at 256 px they would look smeared up close. (2026-12-30)
- **KTX2 textures and meshopt models in the HD Pack.** Textures are UASTC KTX2 with mipmaps, which the GPU
  keeps at a byte a texel instead of four, and every model is meshopt-compressed and quantized. Textures on
  the GPU fall from about 210 MB to about 100 MB with no visible change, while the download grows from about
  41 to 53 MB, as UASTC is larger than JPEG. The Weapons keep JPEG, or it would pass 60 MB, and the foliage
  atlas is lossless WebP. UASTC without rate-distortion loss, and no ETC1S, so normals show no blocks. The
  KTX2 loader's own Zstandard decoder is left out of the build, as every texture is Basis Universal. Why:
  phones run short of memory long before storage, and a smaller upload stutters less. (2026-12-30)
- **Real assets, not code-built shapes, in HD 3D.** A rigged soldier, a model for every Weapon, vehicles,
  market stalls, barrels, crates, sandbags and trees, by Quaternius and AliceCassie, and PBR texture sets
  (colour, normal, roughness at 1024 px) from ambientCG, all CC0, and the six character models the owner
  made with Tripo3D, which are not CC0; credited on the Credits Screen and in the
  pack's LICENSES.txt. Sources are pinned by SHA-256. Asset hosts may refuse CI runners, so the soldier is
  read from a pinned GitHub mirror and the small models are kept in the repository, gzipped and as base64.
  No Draco. (2026-12-29)
- **The HD Pack is committed.** The `HD Pack` workflow builds it from the pinned sources when the builder
  changes and commits the result. Why: builds never depend on third-party hosts, and the sources change
  rarely. (2026-12-29)
- **Golden hour.** One warm sun 28° up in the west-south-west over a cool sky fill, and a sky and sun
  environment map built with `PMREMGenerator` for the reflections of glass, zinc roofs, water, vehicles and
  Weapons. The sky dome takes golden colours that meet the fog. Why: long shadows and warm light make the
  town read as a real place. (2026-12-29)
- **HDR, bloom and ACES.** The frame is drawn into a half-float target with 4× multisampling; light brighter
  than white is blurred at half and quarter size and added back before ACES tone mapping. Why: sun glints,
  muzzle flashes, tracers and blasts glow without washing out textures; no add-on effect chain. (2026-12-29)
  The canvas is left unsmoothed in HD 3D, whose frame arrives there already resolved; a failed HD 3D start
  reloads once into Classic with its smoothing. Why: a second multisampled buffer cost memory and fill for
  nothing. (2026-12-30)
- **Sun shadows.** A 2048² `PCFShadowMap` over 64 m, snapped to its texels, with soldiers, the 6 nearest Bots within
  40 m, Street Things, trees and Shadow Casters; other Bots keep a soft round shadow. Why: PCF soft shadows are
  gone from the pinned `three`, and texel snapping stops the shimmer. (2026-12-29)
- **Shadow Casters.** Only the chunk triangles near the player are copied into the shadow pass. Why: casting
  whole 250 m chunks would double the triangles drawn. (2026-12-29)
- **Models where the boxes stood.** HD 3D draws Street Things within 100 m and trees within 120 m as instanced
  models on the Classic transforms, so World Pack collision is unchanged; farther off, trees stay Leaf Cards.
  Grass tufts, instanced and swaying, cover grass and earth within 45 m, but not the story compounds'
  yards, drive or lockup. Why: depth and silhouettes up close
  where they show, without new collision or downloads. (2026-12-29)
- **HD 3D budgets.** At most 60 draw calls and 500k triangles a frame, counting the shadow and bloom passes,
  on any view or battle that CI draws. Why: modern phones draw them at 60 fps; Classic keeps 25 and 200k.
  (2026-12-29)
- **Compound budget.** Views round the South Checkpoint or the Police Station may take 85 draw calls and 700k
  triangles in HD 3D; a Hard Outpost with the Squad drew at most 79 and 660k, a Hard Rescue 72 and 603k.
  Classic stays within 25 and 200k. Why: the compound, its garrison and the Squad are all in view at once, and
  maps, shadows and render size were not to be lowered. (2026-12-31)
- **Models outside the shadow map.** The instanced HD Models draw into the sun's shadow map only those that
  can reach it. Why: fewer draw calls and triangles with the same shadows. (2026-12-31)
- **JavaScript budget.** 318 KB gzip: the Tactical Map and the objective waypoint add about 4 KB to the
  312.1 KB with the Rescue; merging their repeated code did not make it smaller. Starting HD 3D without
  re-reading the HD Pack, even frame pacing and the figures made ahead add about 0.8 KB, after dropping the
  unused module preload polyfill and tightening the new code; other minifier settings gain nothing.
  (2026-12-31)
- **GLTFLoader without unused extensions.** The build leaves out of it the extra material kinds, WebP and
  AVIF textures, lights and GPU instancing, which no game model uses; `check-build` fails a build whose model
  needs one. Why: it saves about 3 KB, more than the Free Walk jump and buttons, the health bars and the
  full-screen button add, within the 318 KB budget and with the same picture. (2026-12-31)
- **HD Bots.** Each Bot Variant is one instanced draw of its character model, each Bot's bone matrices a row
  of a float texture, posed by the Mixamo Rig; their rifles are one more instanced draw. Bots out of view are
  skipped and far ones posed every second or fourth frame, and they show a little of their colour even in
  shade. A variant whose model is missing is drawn as a lighter copy (about 1,800 triangles) of the HD
  Soldier with orange helmet and arm bands, its kind tinting the jacket; textured variants keep their own
  colours, so only size tells their kinds apart. Why: the owner's models. (2026-12-30)
- **Characters.** The Playable Characters ship as supplied, except that the two vertices of DeDee weighted to
  an auto-rigger's unposed `neutral_bone` follow their neighbour; the Bot models are cut to about 7,000
  triangles by the HD Pack Builder, keeping all 65 joints, their weights and 1024 px textures, since up to 24 are on
  screen. The models carry no clips, so the Mixamo Rig poses them in code. Why: a full wave at 60 fps.
  (2026-12-30)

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
- **The Tactical Map is a 2D canvas over the fight,** drawn from the Ground Raster already loaded, so it
  adds no download. The fight goes on underneath with the player standing still, as in phone shooters; it
  is offered only in fights. Why: pausing would let a player stop a fight by looking at the map.
  (2026-12-31)
- **The objective waypoint is one DOM node** moved with a transform and written only when it changes;
  objectives out of view show as an arrow on a ring round the middle of the screen, clear of the buttons at
  the sides. Why: no draw calls and no layout work on a quiet frame. (2026-12-31)

## PWA and hosting

- **A new version applies itself on the Home Lobby only.** During play and Pause it waits for the Update tap
  or the way back to the lobby, and the service worker never skips waiting on its own. `public/_headers` makes
  the app shell and service worker revalidate and lets hashed assets be kept for a year. Why: phones stayed on
  old versions, and a mid-match switch could mix old and new files. (2026-12-30)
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
- **Combat Milestone = Wave Survival:** the player and their Squad vs Bots spawning on Road Graph nodes
  35–120 m from the player. The Squad supersedes the earlier "no Ally AI". (2026-12-28, 2026-12-31)
- **Expansion Milestone later:** Story Missions (3–5 JSON missions with Radio Text, no 3D cutscenes) and
  optional Room Code Multiplayer on Cloudflare Durable Objects over WebSockets. Why not WebRTC
  peer-to-peer: Myanmar 4G is behind carrier-grade NAT, so direct connections fail without a relay
  anyway. (2026-12-28)

## Dependencies

- **App:** `three`, `vite`, `vite-plugin-pwa` (with `workbox-window`), TypeScript.
- **Map Builder:** `earcut`, `polygon-clipping`, `sharp`, `@gltf-transform/core`.
- **HD Pack Builder:** `@gltf-transform/core` and `sharp`, both already in use, `meshoptimizer` to lighten
  models and their far copies, and the system `unzip` of the CI runner. (2026-12-29)
  `@gltf-transform/extensions` and `functions` to compress the models, and `ktx2-encoder` (the Basis
  Universal encoder) with `ktx-parse` for KTX2 textures. (2026-12-30)
- **Tests and delivery:** `vitest`, `@playwright/test`, `wrangler`.
- **Tooling.** `@types/three` and `@types/node` for type-checking; `eslint` with `typescript-eslint` for
  the module import rules; `workbox-build` as `vite-plugin-pwa`'s required peer. TypeScript stays on 6.0
  because `typescript-eslint` does not support 7 yet. (2026-12-28)
- Anything else needs a line here first. (2026-12-28)

## Not being built

Terrain and elevation; enterable buildings or roofs; chunk streaming;
Draco geometry, or quantised geometry outside the HD Pack; logarithmic depth; shadows, PBR or real-time lights outside HD 3D;
`three-mesh-bvh`;
navmesh; an ECS framework; dynamic resolution; a CDN console such as eruda; an IndexedDB logger;
telemetry, analytics or accounts; 3D cutscenes; WebRTC peer-to-peer; Lighthouse PWA audits
(removed from Lighthouse). (2026-12-28)
