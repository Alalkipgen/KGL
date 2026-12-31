# Testing

There is no laptop, so CI is the test bench and the phone is the final judge. One rule holds everything
together: **build `dist/` once, test that `dist/`, deploy that `dist/`.** Names follow
[GLOSSARY.md](GLOSSARY.md).

## CI jobs

Jobs run on every push and pull request (`.github/workflows/ci.yml`); `deploy` only for pull requests and
`main`, `update-snapshots` only when run by hand. `check` and `build` wait for `map` and use its packs.

| Job | Proves | Arrives with |
|---|---|---|
| `labels` | No work labels in files, file names, commit messages, branch name, PR title and body; the Label Check passes its self-test | now |
| `check` | `tsc --noEmit`, lint with the module import rules, `vitest`: projection test vectors, winding, World Pack reader, Collision Fuzz | PWA Shell |
| `map` | Map Builder runs twice from `data/raw/` with identical packs; uploads the packs and the Map Report | World Pack |
| `build` | `vite build`; precache assertions; size budgets | PWA Shell |
| `e2e` | Playwright on SwiftShader WebGL: boot, CI Poses, budgets, walking, Input Reset, Context Resume | PWA Shell |
| `offline` | Offline Test: the game boots with the server gone | PWA Shell |
| `deploy` | Preview Deploy of the tested `dist/`; production from `main` | PWA Shell |
| `update-snapshots` | Manual (`workflow_dispatch` on a branch): refreshes CI Pose baselines and commits them to it | Render Pack |

### `check`

Type check, lint and unit tests; locally, `npm run check`.

- Projection: the test vectors in ARCHITECTURE.md › Coordinates and winding, both directions, ±0.01 m.
- Winding: `signedAreaXZ` sign for known rings; roof normal +Y; wall normal (−dz, dx).
- **Collision Fuzz** (Node, no GPU): 10k random `moveCircle` calls over the real World Pack with seed 1,
  plus one random seed printed in the log. Fails on a position inside a ring or a trunk, a non-finite value or a
  move longer than asked. A failure prints the seed and the move to replay it. Locally, run `npm run map`
  first.
- Wave Survival on a made-up road with a seeded random: spawns away from Neutral Sites, ammo, reload and
  kills, Auto Fire, Scopes, Shield Wall, Enemy Airstrikes never near a Neutral Site, Bot paths.
- Squad: the other three join, follow out of the camera's way and aim, fire on Bots they see and never on the
  player, draw some Bot fire, go DOWN, are revived by holding REVIVE, bleed out sooner on Hard and rejoin at the
  next wave. Behind a wall they step out to find an angle and come back when the player moves off; badly hurt,
  one falls back until it recovers, never across a Shield Wall, and going DOWN ends the retreat; an angle is
  dropped once its Bot is out of range; they look for spots one a step; the one a story cannot lose stays close.
- Health bar sight: smoke, a Shield Wall or a building hides a Bot.
- HD Pack loading: an update or a pending check opened offline waits until online again, and a missing optional
  model still starts without hashing.
- Outpost: the garrison and alive caps of each Difficulty, the breach bringing reinforcements under the cap,
  the Capture Ring pausing while contested, winning, losing when the player dies, and the volley limit.
- Rescue: the compound's ways walkable and its doorway open only once the cell is, OPEN CELL held within reach,
  DeDee joining and fighting, reinforcements under the cap, DeDee bleeding out failing it, and winning.
- Tactical Map view: fitting, clamping, zooming about a point, a map with no size or scale, label placing;
  the Objective Waypoint's names, its place on screen and its edge arrows, up and down included, at any aspect.
- Sim Loop speeds, step limit and wall sliding, the Floating Joystick curve, and the Bench Walk loop: on a
  made-up street grid, then 90 s through the real World Pack without ever entering a wall.
- Map Builder rules on small hand-made maps: footprint cleaning, alignment, unions and gap bridges, water
  corridors, Road Graph, Spawn Points, Neutral Sites, Landmark Overrides, World Pack round trip and
  refusals, prop placement, deterministic output.

### `map`

- Fails on: a Raw Map Data file that does not match `manifest.json`, a Landmark Override matching 0 or > 1
  footprints, a 500 m square with a road but no valid Spawn Point, more than 65,535 ring edges, two runs with
  different packs. With the Render Pack also on a roof normal not +Y.
- Map Report: footprint, road, water and POI counts; repaired and dropped rings; dedupes; Alignment Check
  shift and road-inside-footprint length; gaps closed; Spawn Points per 500 m square; Neutral Sites; candidates
  for Landmark Overrides; pack size.
- `map-top.png` (the whole Tamu Core) and `map-detail.png` (around the market): footprints, roads,
  Collision Rings and Spawn Points from above, to compare with openstreetmap.org on the phone.
- The `deploy` job posts the report and both images as a sticky PR comment.

### `build`

- Every file in `dist/` is in the Workbox precache manifest in `dist/sw.js`, except `sw.js`, the Workbox
  runtime, `404.html`, `_headers` and `/ci/`; a file skipped for size fails the job (Workbox only warns). A
  build without the World Pack or `_headers` fails.
- Budgets from AGENTS.md: precache total ≤ 7 MB, each pack within its limit (from World Pack on), JavaScript ≤ 318 KB gzip,
  `dist/404.html` present.
- HD Pack: not precached, ≤ 60 MB in all, each file under 25 MiB, textures ≤ 215 MB on the GPU (KTX2 at
  its compressed size), every file listed
  in its manifest with its exact size.
- The job summary prints every size.

### `e2e`

- Chromium launched with `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`;
  the test first asserts WebGL2. Viewport 915 × 412 at device scale 1, `hasTouch`.
- Test hooks exist only with `?e2e=1`, in the same build that ships: `window.__kgl.ready`, `setPose(name)`,
  `stats()` (draw calls, triangles, render size), `probe()` (draw and read a sky and a ground pixel),
  `loseContext()`, `restoreContext()`, `world()` (World Pack counts and blocked Spawn Points),
  `player()` (position, look, and whether it is inside a wall), `step(n)` (exactly `n` Sim Loop steps
  with what is held), `warp(x, z, yaw)` and `defeat()` (every enemy in play falls). `?bench=1&benchSeconds=2` shortens the Bench Walk, only with `?e2e=1`.
- Wave Survival: a battle starts, Bots arrive within budget, Fire spends ammunition, a Scope is chosen and
  Menu goes back. Button Layout: a button is dragged, a finger grip applied, and both survive a reload.
- Squad: a battle starts with the other three; holding the Revive button, or E, brings a DOWN Squadmate back,
  and the next battle after Menu starts with everyone on their feet. A DOWN Squadmate behind the camera keeps
  its REVIVE marker at the screen's edge. The Tactical Map hides the health bars while open.
- Also: Tap to Start, budgets, the Look Probe line, Pixel Cap on a high-density screen, Back Guard, Esc,
  Credits Screen, the World Pack loading with every Spawn Point free, the error screen when a pack is
  missing, and the Bench Walk down to its result card.
- **CI Poses** (in Classic): spawn on a road; the Bench Walk's heaviest view; long market street view to fog end; narrow alley; Tamu Core edge
  looking out; oblique view 60 m above the centre (catches inside-out roofs). At each: screenshot diff
  against `tests/e2e/baselines/` with a small tolerance, draw calls ≤ 25, triangles ≤ 200k. On failure
  the `e2e-results` artefact holds the new screenshots and differences; when the change is wanted, run
  `update-snapshots` on the branch.
- Walking: keyboard, then two-finger touch through CDP `Input.dispatchTouchEvent` (joystick and look at
  once); the player moves and never enters a ring.
- Input Reset: a cancelled touch mid-drag stops movement, and Pause drops a held key.
- Free Walk: only Jump and Free Look show, by button and Space the eye rises 0.7 m and more and lands, and
  First person view takes Free Look away. The Bench Walk shows neither. Unit tests hold the arc to about
  0.80 m, with no jump in the air, and keep a press from a frame too short for a sim step.
- Full screen: the Home Lobby's button goes full screen and back.
- Settings Screen: a higher touch sensitivity turns the view further for the same drag, and survives a
  reload.
- Gyro Look: made-up `devicemotion` events turn nothing while it is off and turn the view once it is on
  in the Settings Screen; On and the sensitivity survive a reload.
- Context Resume: `loseContext()` shows Pause; restore and tap redraw a non-blank frame.
- Home Lobby: Normal is chosen at first, Play starts the chosen mode, Settings and Credits come back to the
  lobby, and the Bench Walk has only Tap to Start. The Mode Tabs drop Free Walk for the stories.
- Outpost: the start south of the boom gate with 14 enemies and the Squad, within the Classic budget; the
  breach, the yard held, the Capture Ring and the Mission Screen, then Menu back to the Outpost tab.
- Rescue: with DeDee last chosen John takes over, the start with 12 guards and two Squadmates, the yard, OPEN
  CELL held until DeDee joins, both in the Extraction Zone and DeDee RESCUED, within the Classic budget.
- Tactical Map: opens from the Minimap and with M, zooms with its buttons, the wheel and a pinch, takes and
  clears a Waypoint Pin and none with a right click, stops the keyboard walking while the fight goes on live
  under it, and closes with ×, a tap outside, M or Esc without pausing. A right click neither opens it from the
  Minimap nor closes it from outside, and with the frame loop running the wheel and a pinch zoom it. The Story
  Mission tests also read the Objective Waypoint's names and distance, gone while the map is open, and Free
  Walk has neither.
- Classic is tested with `?hd=0`. HD 3D boots by default, four third-person views (`stand(name)` hook) stay
  within its budget, and it survives a lost context. With Classic picked in Settings nothing of the HD Pack is
  asked for; Settings downloads it, switches to HD 3D and back.
- A Hard Outpost stays within the compound budget in HD 3D at the start and from two views across the yard.
- The Rescue tab holds DeDee's card as CAPTIVE and switches to John; a Hard Rescue stays within the compound
  budget in HD 3D at the start, the gate and across the yard.
- Character Select loads all seven character models with no console error or warning, switches between John,
  Peter, Samuel and DeDee and keeps the choice over a reload; with the models missing, HD 3D still plays a
  battle with the HD Soldier.
- The canvas is multisampled in Classic and not in HD 3D; an HD Pack that cannot load leaves a smoothed
  Classic, and the next load tries HD 3D again. The Wake Lock is held only while playing.
- Graphics Comparison: the same views and the same moment of a battle (the frame loop held, so the same sim
  steps run) in Classic and HD 3D side by side, with draw calls, triangles and a short Bench Walk of each,
  written to `compare-report/` (the `compare-report` artefact). The HD 3D battle stays within budget.
- No console errors in the run.
- FPS is never budgeted here: SwiftShader speed says nothing about a phone. The Graphics Comparison's
  frame times only compare the two modes on the same CPU.

### `offline`

1. Serve `dist/` with `vite preview`; load the page; wait until the service worker controls it and
   Offline Ready shows.
2. Kill the server process.
3. Reload. The game must reach `__kgl.ready` and open the Credits Screen; `?debug=1` must open too.

HD 3D, the default, is checked the same way: after the first open has downloaded the HD Pack, a reload with
the server gone must start in HD 3D.

The Offline Ready badge stays hidden in play.

The same job proves the Update Prompt with a changed `sw.js` in a copy of `dist/`: on the Home Lobby the new
version applies itself with one reload; during play and Pause nothing reloads until the Update tap or the
return to the lobby.

### `deploy`

- `wrangler pages deploy dist` (secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) with the branch
  name; the branch alias URL goes into a sticky PR comment. Pushes to `main` deploy production after
  every other job passes. Without the secrets the job warns and skips.
- The deployed URL must serve `/` and answer 404 for a missing file.
- The map images and the Graphics Comparison ride along under `/ci/`, which the precache ignores, so
  the PR comments can show them on the phone.
- Checks the preview's `content-encoding` for the `.bin` and `.glb`; if Cloudflare does not compress
  them, the job says so in its summary.

## Phone bench

The Walk-Test Exit Criteria are measured here, on the owner's phone and the low-end reference.

**Before:** install the preview as an app (Add to Home screen) and wait for Offline Ready; battery
≥ 50 %, not charging, battery saver off, brightness about half, other apps closed.

**Runs:** open the installed app with `?bench=1` three times:

1. cold — the first launch after a reboot or 10 min idle;
2. after 5 min of free walking;
3. after 10 min of free walking — the run the Exit Criteria use.

The Bench Walk holds a screen Wake Lock, walks its 90 s Road Graph loop and shows **Copy JSON**. Paste each
result into one GitHub issue titled `Bench: <phone> <short commit>`.

`?bench=1` runs HD 3D, the default; run `?bench=1&hd=0` for Classic. The Bench JSON names the Graphics Mode.

**Bench JSON:** app commit, Graphics Mode, run (cold / 5 min / 10 min), timestamp, user agent, GPU string, device pixel
ratio, CSS size, render size, refresh estimate, load-to-controllable ms, frame time p50/p95/p99, long
frames > 50 ms and > 100 ms, max draw calls and triangles, context losses, errors.

**Manual checks** (same session, ticked in the issue):

- [ ] Floating Joystick and Look Drag together, with no lag felt
- [ ] Gyroscope on: the view follows the phone the right way up and down, left and right, in both
      landscape directions
- [ ] Pull the notification shade, press home, switch apps (×5): joystick never stuck, game resumes
- [ ] 10 min of walking: no exit by back gesture, no stuck spot, no wall pass-through
- [ ] Every Landmark Override recognisable; no z-fighting or missing walls seen
- [ ] Airplane mode: the app starts and the Credits Screen opens
