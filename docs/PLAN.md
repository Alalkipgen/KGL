# Plan

What is open now. Decisions are in [DECISIONS.md](DECISIONS.md), tests in [TESTING.md](TESTING.md),
names in [GLOSSARY.md](GLOSSARY.md).

## Where things stand

- PWA Shell is on `work/scaffold-pwa`: app code, unit, browser and offline tests, CI jobs and Preview
  Deploy. Its preview still needs the phone check.
- Raw Map Data for the Tamu Core is verified but not yet committed: ~4,976 Microsoft Global ML Building
  Footprints (QuadKey 132022310, no heights), ~381 OSM roads, 2 waterways including the Lokchao River,
  19 POIs.
- Next: World Pack on `work/tamu-world-pack`, after the PWA Shell merges.

## Walk-Test Milestone

Four branches, one after another. Each merges only with every CI job green and its preview checked on
the phone.

1. **PWA Shell** — `work/scaffold-pwa`
   - Empty Three.js scene with fog and sky at the Pixel Cap and Frame Cap on Android Chrome.
   - Tap to Start, Back Guard, Pause, Update Prompt, Offline Ready, Credits Screen, `404.html`.
   - Debug HUD with frame times and GPU string; Context Resume after a forced context loss.
   - CI: `labels`, `check`, `build` (precache assertions), `e2e` smoke, `offline`, `deploy`.
2. **World Pack** — `work/tamu-world-pack`
   - Raw Map Data and its manifest committed under `data/raw/`; Landmark Overrides in `data/landmarks.json`.
   - Map Builder writes the World Pack; two runs give the same SHA-256.
   - `WorldQuery` (`moveCircle`, `raycast`, `isBlocked`, `spawns`) reads it in browser and Node.
   - Collision Fuzz green; Map Report and top-down PNG on the PR; Alignment Check applied or explained.
   - Every Landmark Override matches one footprint; Neutral Sites flagged; Spawn Points in every chunk
     that has a road.
3. **Render Pack** — `work/tamu-render-pack`
   - Map Builder writes the Render Pack and Ground Raster; the city renders with Baked Lighting and fog.
   - At every CI Pose: draw calls ≤ 25, triangles ≤ 200k, no inside-out wall, no z-fighting.
   - Look Probe names the building in the crosshair; pack sizes within budget.
4. **Walk Controls** — `work/player-controls-collision`
   - Floating Joystick, Edge Sprint, Look Drag, Input Reset, Desktop Controls.
   - The player starts at a Spawn Point and slides along Collision Rings through `moveCircle`.
   - Bench Walk with Copy JSON; `e2e` walks with keyboard and with two-finger touch.

Then stop and run the Walk-Test on real phones (TESTING.md › Phone bench).

## Walk-Test Exit Criteria

Every row must pass on both phones. A failing row is fixed on a branch named for that feature, followed
by a new Bench Walk. The Combat Milestone does not start until all rows pass.

| Check | Pass |
|---|---|
| Phones | The owner's phone and one low-end reference (3–4 GB RAM, Mali-G52-class GPU); model and GPU string recorded |
| Frame time | Third Bench Walk (after 10 min of play): p95 ≤ 20 ms owner phone, ≤ 28 ms low-end |
| Hitches | Long frames > 100 ms after load: ≤ 1 per minute |
| Start | Cold offline start to controllable: ≤ 5 s owner phone, ≤ 8 s low-end |
| Size | Precache total ≤ 7 MB |
| Draw cost | At every CI Pose: draw calls ≤ 25, triangles ≤ 200k |
| Stability | 15 min play with 5 background/foreground cycles: 0 crashes, 0 blank screens |
| Collision | Collision Fuzz: 0 failures; 10 min walk: 0 stuck, 0 passes through a wall |
| Map accuracy | Map Report: road length inside footprints ≤ 3 % after the Alignment Check; the owner recognises every Landmark Override on the walk |
| Rendering | 0 z-fighting and 0 inside-out walls at CI Poses and on the walk |
| Touch | Floating Joystick and Look Drag work together; 0 stuck joystick after notification shade, home and app switch; 0 exits by back gesture in 10 min |
| Offline | In airplane mode after install the game starts and the Credits Screen opens |

## Combat Milestone

Starts only after the Walk-Test passes.

- **Wave Survival**: solo against waves of Bots. Bots spawn at Road Graph nodes 35–120 m (straight line)
  from the player, never at a Neutral Site. No Ally AI.
- Built from Weapons (hitscan through `WorldQuery.raycast`), Bots (Road Graph and `moveCircle`), Combat
  HUD, Minimap (Ground Raster) and audio unlocked in Tap to Start.
- Done when Wave Survival is playable offline and the Walk-Test Exit Criteria still pass during a full wave.

## Expansion Milestone

Later, after Wave Survival ships.

- **Story Missions**: 3–5 data-driven JSON missions with Radio Text; no 3D cutscenes; no target or
  objective at a Neutral Site.
- **Room Code Multiplayer** (optional): rooms joined by code, one Cloudflare Durable Object per room,
  WebSockets. Not WebRTC peer-to-peer: Myanmar 4G sits behind carrier-grade NAT.

## Open owner decisions

- Which low-end reference phone the Walk-Test uses.
- The code licence (the packs are ODbL either way).
- Bots per wave and the wave cap for Wave Survival.
- The production domain (the Pages project is `kuki-galhang` for now).
- The Cloudflare secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, needed for Preview Deploy.

## Risks

- Microsoft footprints and OSM roads may be offset by metres; the Alignment Check measures it before the
  Render Pack is built.
- Low-end phones throttle after ~10 min; the third Bench Walk is the number that counts.
- iOS Safari has no fullscreen on iPhone and keeps home-screen storage apart from Safari's; tested after
  Android.
- Cloudflare may not compress `.bin`; the `deploy` job checks `content-encoding` (TESTING.md).
