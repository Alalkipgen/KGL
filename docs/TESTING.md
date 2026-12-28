# Testing

There is no laptop, so CI is the test bench and the phone is the final judge. One rule holds everything
together: **build `dist/` once, test that `dist/`, deploy that `dist/`.** Names follow
[GLOSSARY.md](GLOSSARY.md).

## CI jobs

All jobs run on every push and pull request (`.github/workflows/ci.yml`). Only `labels` exists while the
repository holds docs; each other job arrives with the feature it tests.

| Job | Proves | Arrives with |
|---|---|---|
| `labels` | No work labels in files, file names, commit messages, branch name, PR title and body; the Label Check passes its self-test | now |
| `check` | `tsc --noEmit`, lint with the module import rules, `vitest`: projection test vectors, winding, World Pack reader, Collision Fuzz | PWA Shell |
| `map` | Map Builder runs twice from `data/raw/` with identical SHA-256; Map Report and top-down PNG posted on the PR | World Pack |
| `build` | `vite build`; precache assertions; size budgets | PWA Shell |
| `e2e` | Playwright on SwiftShader WebGL: boot, CI Poses, budgets, walking, Input Reset, Context Resume | PWA Shell |
| `offline` | Offline Test: the game boots with the server gone | PWA Shell |
| `deploy` | Preview Deploy of the tested `dist/`; production from `main` | PWA Shell |
| `update-snapshots` | Manual (`workflow_dispatch`): refreshes CI Pose baselines and commits them to the PR branch | Render Pack |

### `check`

- Projection: the test vectors in ARCHITECTURE.md › Coordinates and winding, both directions, ±0.01 m.
- Winding: `signedAreaXZ` sign for known rings; roof normal +Y; wall normal (−dz, dx).
- **Collision Fuzz** (Node, no GPU): 10k random `moveCircle` calls over the real World Pack with seed 1,
  plus one random seed printed in the log. Fails on a position inside a ring, a non-finite value or a
  move longer than asked. A failure prints the seed and the move to replay it.

### `map`

- Fails on: a Landmark Override matching 0 or > 1 footprints, a roof normal not +Y, an earcut deviation
  > 1e-3 left unrepaired, a Spawn Point at a Neutral Site, two runs with different SHA-256.
- Map Report as a sticky PR comment: footprint, road, waterway and POI counts; repaired and dropped rings;
  dedupes; Alignment Check shift and road-inside-footprint length before and after; gaps closed; Spawn
  Points per chunk; Neutral Sites; pack sizes.
- `map-top.png`: footprints, roads, Collision Rings and Spawn Points from above, to compare with
  openstreetmap.org on the phone.

### `build`

- The Workbox precache manifest in `dist/sw.js` lists `world-pack.bin`, `render-pack.glb`, `ground.webp`
  and `packs.json`; a file skipped for size fails the job (Workbox only warns).
- Budgets from AGENTS.md: precache total ≤ 7 MB, each pack within its limit, JavaScript ≤ 300 KB gzip,
  `dist/404.html` present.
- The job summary prints every size.

### `e2e`

- Chromium launched with `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`;
  the test first asserts WebGL2. Viewport 915 × 412 at device scale 1, `hasTouch`.
- Test hooks exist only with `?e2e=1`, in the same build that ships: `window.__kgl.ready`, `setPose(name)`,
  `stats()` (draw calls, triangles, render size), `step(n)` (advance the Sim Loop), `loseContext()`.
- **CI Poses**: spawn on a road; long market street view to fog end; narrow alley; Tamu Core edge
  looking out; oblique view 60 m above the centre (catches inside-out roofs). At each: screenshot diff
  against `tests/e2e/baselines/` with a small tolerance, draw calls ≤ 25, triangles ≤ 200k.
- Walking: keyboard, then two-finger touch through CDP `Input.dispatchTouchEvent` (joystick and look at
  once); the player moves and never enters a ring.
- Input Reset: a `pointercancel` mid-drag stops movement.
- Context Resume: `loseContext()` shows Pause; restore and tap redraw a non-blank frame.
- No console errors in the run.
- FPS is never measured here: SwiftShader speed says nothing about a phone.

### `offline`

1. Serve `dist/` with `vite preview`; load the page; wait until the service worker controls it and
   Offline Ready shows.
2. Kill the server process.
3. Reload. The game must reach `__kgl.ready` and open the Credits Screen.

### `deploy`

- `wrangler pages deploy dist` (secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`) with the branch
  name; the preview URL goes into a sticky PR comment. Pushes to `main` deploy production after every
  other job passes.
- CI Pose screenshots and `map-top.png` ride along under `/ci/`, which the precache ignores, so the PR
  comment can show them on the phone.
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

**Bench JSON:** app commit, run (cold / 5 min / 10 min), timestamp, user agent, GPU string, device pixel
ratio, CSS size, render size, refresh estimate, load-to-controllable ms, frame time p50/p95/p99, long
frames > 50 ms and > 100 ms, max draw calls and triangles, context losses, errors.

**Manual checks** (same session, ticked in the issue):

- [ ] Floating Joystick and Look Drag together, with no lag felt
- [ ] Pull the notification shade, press home, switch apps (×5): joystick never stuck, game resumes
- [ ] 10 min of walking: no exit by back gesture, no stuck spot, no wall pass-through
- [ ] Every Landmark Override recognisable; no z-fighting or missing walls seen
- [ ] Airplane mode: the app starts and the Credits Screen opens
