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
| Combat Milestone | Wave Survival | alongside the Walk-Test, by the owner's call |
| Expansion Milestone | Story Missions, then optional Room Code Multiplayer | Wave Survival ships |

## Features

### App shell and UI — `src/ui/`

| Name | What it does | Where |
|---|---|---|
| PWA Shell | Vite + TypeScript + Three.js app: manifest, service worker, `404.html`, Frame Cap, Context Resume | `work/scaffold-pwa` |
| Tap to Start | First screen; its tap enters fullscreen, locks landscape, adds the Back Guard entry and later unlocks audio | `src/ui/` |
| Back Guard | `pushState` entry made after Tap to Start; the Android back gesture opens Pause instead of leaving | `src/ui/` |
| Pause | Overlay for back gesture, Esc, hidden page and context loss: Resume, Credits Screen, Update Prompt | `src/ui/` |
| Offline Ready | Shown once the precache is complete and `navigator.storage.persist()` was asked: in the Home Lobby's status, or the Bench Walk's badge | `src/ui/` |
| Update Prompt | `registerType: 'prompt'`: a new version applies itself on the Home Lobby; during play it waits for the Update tap on Pause or the way back | `src/ui/` |
| Credits Screen | Offline ODbL attribution and third-party licences | `src/ui/` |
| Debug HUD | `?debug=1` overlay refreshed at 4 Hz: frame times, draw calls, triangles, render size, GPU, lat/lon, Look Probe, recent errors | `src/ui/` |
| Look Probe | Debug HUD line naming the building in the crosshair (id, height) through `WorldQuery.raycast` | `src/ui/` |
| Bench Walk | `?bench=1`: 90 s scripted walk on a fixed Road Graph loop, then Copy JSON | `src/ui/` |
| Wake Lock | Keeps the screen on while a walk or fight is played; let go on Pause and at the end | `src/ui/wake-lock.ts` |
| Settings Screen | What the player can change, kept on the phone; opens from Tap to Start, Pause and the gear button during play | `src/ui/` |
| Free Walk | The Home Lobby's mode without a fight: walk the town | `src/ui/` |
| Home Lobby | The start screen: the player's figure on the live street with the choices in the corners | `src/render/lobby.ts`, `src/ui/screens.ts` |
| Mode Tabs | The Home Lobby's Battle, Outpost and Rescue tabs above the modes; the two Story Missions have no Free Walk | `src/ui/screens.ts` |
| Mission Screen | How a Story Mission went: captured or failed, with time, kills, revives and Difficulty | `src/ui/screens.ts` |
| Combat HUD | Health and armour, ammo, wave and score, crosshair, hit and damage marks, kill feed, Weapon picker and the action buttons | `src/ui/` |
| Tactical Map | The whole town's Ground Raster over the fight, opened by tapping the Minimap or with M: pinch, wheel and drag, +, − and Center, landmark names, the Squad, the objective, spotted Bots, Enemy Airstrikes and the Waypoint Pin | `src/ui/tactical-map.ts` |
| Waypoint Pin | A spot the player taps on the Tactical Map, also shown on the Minimap; a tap on it takes it away | `src/ui/tactical-map.ts` |
| Objective Waypoint | A Story Mission's next spot marked on screen with its name and distance, or an arrow when it is out of view | `src/ui/waypoint.ts` |
| Weapon Slots | The two Weapons at the bottom of the Combat HUD: tap the other to switch, the one in use to holster or draw it; a pick from the picker fills the one in use | `src/ui/` |
| Holster | The Weapon stowed: empty hands, a faster walk; drawn again by its slot, another Weapon, Fire, Scope, Reload or Throw | `src/sim/` |
| Free Look | The eye button, or Alt with a mouse: held, the drag turns the camera round the player, not the player; it swings back on letting go | `src/sim/`, `src/input/` |
| Button Layout | Editor that moves, resizes, fades or hides Combat HUD buttons, with two, three and four finger grips; kept on the phone | `src/ui/` |
| Peek | Leaning the head out left or right, from behind cover; shots and Bot sight start at the head | `src/sim/` |
| Left Fire | Second Fire button for the left forefinger, off until a grip or the editor turns it on | `src/ui/` |
| Scope Overlay | Lens and reticle drawn over the view for each Scope | `src/ui/` |
| Game Sound | Combat sounds synthesised with WebAudio, quieter and panned by distance | `src/ui/` |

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
| World Pack | Versioned binary: Collision Rings, trunks, Spatial Grid, Road Graph, Spawn Points, Neutral Sites, POIs | `world-pack.bin` |
| Collision Rings | Union of building footprints, plus water and Tamu Core bounds; every edge keeps a height, kind and building id | World Pack |
| Spatial Grid | 8 m cells over the Tamu Core; CSR arrays of edge indices | World Pack |
| Road Graph | OSM road junction graph with lengths, classes and clearance-checked edges | World Pack |
| Spawn Points | Validated player positions and headings on Road Graph nodes | World Pack |
| South Checkpoint | The highway compound by the welcome sign: boom gate, gantry sign, Watchtowers, bunkers, houses, barbed wire and the flagpole, set down the same way every time | `src/world/tamu-outpost.ts` |
| Police Station | The Tamu Township Police Station compound across from the hospital: walls and gate with its sign, station house, Lockup, Watchtower, flag and the Extraction Zone | `src/world/tamu-police-compound.ts` |
| Lockup | The barred cell in the Police Station where DeDee is held; its door swings open with OPEN CELL | `src/world/tamu-police-compound.ts` |
| WorldQuery | Pure TypeScript API: `moveCircle`, `raycast`, `isBlocked`, `spawns` | `src/world/` |
| Collision Fuzz | Node test: 10k random moves through `moveCircle`, never inside a ring, never NaN | `check` job |

### Render — `src/render/`

| Name | What it does | Where |
|---|---|---|
| Render Pack | GLB of chunk meshes (250 m) with baked vertex colours, and the prop points | `render-pack.glb` |
| Leaf Atlas | Leaf shapes and painted signs drawn in code at start, cut out by the shader on cards | `src/render/` |
| Combat View | Bots, the Squad, tracers, blasts, zones and walls, drawn in a few batched draw calls | `src/render/` |
| Outpost Scenery | The South Checkpoint's boom gate, gantry sign, wire, flag and Capture Ring in one draw call, plus its towers, crates and trees in Classic | `src/render/outpost.ts` |
| Police Scenery | The Police Station's walls, gate sign, Lockup, cell door, flag and Extraction Zone in one draw call, plus the station house, tower and trees in Classic | `src/render/police.ts` |
| Viewmodel | The Weapon and hands in front of the eye, drawn in a second pass; first person only | `src/render/` |
| Character Figure | A low-poly person built in code with round limbs, a face, hair, hands and boots, lit in its own shader; knees bend and free arms swing. Classic's Bots and Player Figure are made of it | `src/render/` |
| Blob Shadow | A soft round shadow on the ground under each Character Figure, all in one draw call | `src/render/` |
| Player Figure | The player's own body and Weapon, seen in third person, in two draw calls | `src/render/` |
| Street Thing | A parked motorbike, tuk-tuk, loaded truck, cow, vendor stall, market goods, shop name sign, balcony or red-white post, placed by Map Builder and built from a few boxes in code | Map Builder, `src/render/` |
| Landmark Feature | The market gate, water tower or welcome sign, placed by hand | `data/landmarks.json` |
| Eaves | Shaded undersides of sloped metal roofs, added as the city loads | `src/render/` |
| Street Detail | Street Things and Eaves, drawn only within 100 m of the camera | `src/render/` |
| Surface Code | Vertex alpha naming a surface and the bay along a wall, read by the surface shader | `src/world/format.ts` |
| Prop | A tree, plant, utility pole, Street Thing or Landmark Feature; its solid parts block the player and shots, leaves and wires do not | `src/render/`, World Pack |
| Ground Raster | 2048² image of ground, roads and water on one ground mesh | `ground.webp` |
| Baked Lighting | Sun and facing shade plus fake AO, written into vertex colours by Map Builder | Map Builder |
| Pixel Cap | Render size held near 1 MP; set on start, resize and rotation only | `src/render/` |
| Frame Cap | 60 fps limit on high-refresh screens | `src/render/` |
| Context Resume | Pause on `webglcontextlost`; redraw from kept arrays after restore | `src/render/` |

### HD 3D — `src/render/hd/`, `tools/hd-pack/`

| Name | What it does | Where |
|---|---|---|
| Graphics Mode | HD 3D (the default) or Classic, picked on the Settings Screen or with `?hd=1` / `?hd=0`; changing it restarts | `src/render/graphics-mode.ts` |
| Classic | The precached city for low-spec phones: unlit with Baked Lighting and Character Figures | `src/render/` |
| HD 3D | The default mode: PBR surfaces, golden-hour sun and shadows, reflections, Bloom, HD Models and HD Grass, the Playable Characters and HD Bots | `src/render/hd/` |
| HD Pack | The models and textures of HD 3D, downloaded on the first open into the Cache API | `public/hd-pack/v2/` |
| HD Pack Builder | Builds the HD Pack from its pinned sources; run by the `HD Pack` workflow | `tools/hd-pack/` |
| Playable Character | John (the default), Peter, Samuel or DeDee: the player's figure in HD 3D, holding the model of the Weapon in hand | `src/render/hd/character.ts` |
| Character Select | The Home Lobby's portrait cards that pick the Playable Character, kept on the phone | `src/ui/screens.ts` |
| Bot Variant | The look of a Bot in HD 3D, one of `sac`, `pla` and `nscn`, spread evenly over the Bots in play | `src/sim/combat.ts` |
| Mixamo Rig | Poses the character models, which have no clips: stride, breathing, aim, recoil, crouch, prone and the fall | `src/render/hd/mixamo.ts` |
| HD Soldier | The CC0 rigged soldier that stands in for a character model that is missing | `src/render/hd/soldier.ts` |
| HD Bots | The Bots of HD 3D, drawn with one instanced call per Bot Variant and one per Weapon carried | `src/render/hd/crowd.ts` |
| HD Squad | The Squad as their Playable Characters in HD 3D, with round shadows and their rifles in one call | `src/render/hd/squad.ts` |
| Weapon Models | The owner's models of Weapons and throwables, fitted by name; one without a file shows the pack's simple model | `src/render/hd/arsenal.ts`, `public/hd-pack/v2/models/weapons/` |
| HD Ground | HD 3D's PBR ground plane with a road, earth and water mask drawn from the World Pack; its stream ripples | `src/render/hd/ground.ts` |
| HD Grass | Swaying grass tufts on grass and earth within 45 m of the camera | `src/render/hd/grass.ts` |
| HD Models | Instanced 3D models that stand in for Street Things, trees and Shield Walls near the camera, and the South Checkpoint's Watchtowers and crates | `src/render/hd/things.ts` |
| Sky Light | The environment map of the golden sky that glass, roofs, water and metal mirror | `src/render/hd/env.ts` |
| Muzzle Flame | The fire-coloured burst at a gun's muzzle, in both modes | `src/render/muzzle-flame.ts` |
| Bloom | The soft glow of light brighter than white, such as the sun, muzzle flashes and blasts | `src/render/hd/post.ts` |
| Flash Light | The warm point light of a shot or blast in HD 3D | `src/render/hd/flash.ts` |
| Shadow Casters | The chunk triangles near the player, drawn only into the sun's shadow map | `src/render/hd/casters.ts` |
| Scene Models | The owner's models of loot, the shield wall, fighter jet, UAV, Town Cover and trees; one without a file shows its stand-in | `src/render/hd/models.ts`, `public/hd-pack/v2/models/` |

### Sim and input — `src/sim/`, `src/input/`

| Name | What it does | Where |
|---|---|---|
| Sim Loop | Fixed 60 Hz step over plain-data actors | `src/sim/` |
| Town Cover | Sandbag bunkers, checkpoints, barriers, oil drums, parked pickups, Htaw Lar Gyi and motorbikes, and Tamu houses, set down off the roads the same way every time; they block the player, Bots and shots | `src/sim/cover.ts` |
| Camera Rig | Places the third-person camera behind the shoulder, pulled in by walls and ground, or looks through the eyes | `src/sim/` |
| Actor | Plain-data position, heading, velocity and radius; the player and Bots alike | `src/sim/` |
| Intent | One frame of wanted action: move, look, sprint, fire and one-off actions | `src/sim/` |
| Walk Controls | Move and look on touch and desktop, sliding along Collision Rings | `work/player-controls-collision` |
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
| Graphics Comparison | The same third-person views in Classic and HD 3D side by side, with draw calls, triangles and frame times, posted on the PR | `e2e` and `deploy` jobs |
| Preview Deploy | `wrangler pages deploy` of the tested `dist/`; URL commented on the PR | `deploy` job |
| Walk-Test Exit Criteria | The numbers in PLAN.md real phones must meet before the Combat Milestone | PLAN.md |

### Combat Milestone — `src/sim/`

| Name | What it does |
|---|---|
| Wave Survival | The player and their Squad against waves of Bots |
| Squad | The three Playable Characters the player did not pick, fighting beside them; no friendly fire |
| Squadmate | One member of the Squad: it follows loosely off the player's flanks, takes cover, finds angles and falls back when hurt, all on its own |
| DOWN | A Squadmate at no health, lying where it fell while its bleed-out timer runs |
| REVIVE | Holding the Revive button, or E or F, for 3 s beside a DOWN Squadmate to put it back on its feet |
| Difficulty | Easy, Normal or Hard: Bot count, health, damage, aim, reaction, speed, health regrowth and airstrikes |
| Bots | A fictional enemy that moves on the Road Graph and uses the player's `moveCircle`: rifle, rusher, heavy and marksman kinds |
| Patrol | A Bot that has not noticed the player: it roams the streets and sometimes stands at a junction |
| Alert | A Bot that saw or heard the player, was hurt or was called: it hunts until the player is long gone |
| Bot Recycling | A Bot left far behind and out of view moves back into the streets around the player |
| Weapons | Knife, Pistol, Magnum, SMG, Shotgun, M4, MK416, AK, Type 81, G3, LMG, Sniper, RPG and Mortar |
| Scopes | Red dot, holo, 2×, 3×, 4×, 6× and 8×, each Weapon taking them up to its own limit |
| Throwables | Frag, Molotov and smoke |
| Shield Wall | A bulletproof wall raised in front of the player for a while |
| Medkit | Heals over a few seconds; a limited number per wave |
| Pickups | Health, armour and ammunition some Bots drop |
| Kill Streak | Kills without dying earn a UAV sweep, then an airstrike |
| UAV | Shows every Bot on the Minimap for a while |
| Airstrike | Shells on the spot under the crosshair |
| Enemy Airstrike | The Bots' shells on where the player stands, after a siren and red rings; never near a Neutral Site |
| Aim Assist | Shots bend onto a Bot close to the crosshair; less on harder Difficulty; can be turned off |
| Auto Fire | Fires by itself while a Bot is on the crosshair; off until turned on |
| Combat HUD | See App shell and UI |
| Minimap | Ground Raster with the player, Squad and Bots, placed by the same projection; the objective and Waypoint Pin beyond its reach show on its rim; tapped, opens the Tactical Map |

### Expansion Milestone

| Name | What it does |
|---|---|
| Story Missions | Stories fought from the Home Lobby's Mode Tabs: the Outpost and Rescue; no 3D cutscenes |
| Outpost | The first Story Mission: breach the South Checkpoint, hold the yard against reinforcements, then take the flag, in `src/sim/outpost.ts` |
| Capture Ring | The 8 m ring round the South Checkpoint's flagpole, held with no enemy inside to take the flag |
| Rescue | The second Story Mission: breach the Police Station, hold OPEN CELL to free DeDee and escort her to the Extraction Zone, in `src/sim/rescue.ts` |
| Extraction Zone | The green ring round a pickup by the hospital road, where the Rescue ends once the player and DeDee are both in it |
| Captive | DeDee on the Rescue tab: her card is held and the last other pick takes over |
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
`UTF-8`, `SHA-256`; the weapon names `M4` and `G3` on a line that quotes them or speaks of weapons,
rifles or scopes, and in their model paths under `weapons/`; issue links like `#12`; GitHub's squash suffix `(#12)` and `Merge pull request #12
from …` subjects.
