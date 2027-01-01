# Plan

What is open now. Decisions are in [DECISIONS.md](DECISIONS.md), tests in [TESTING.md](TESTING.md),
names in [GLOSSARY.md](GLOSSARY.md).

## Where things stand

- PWA Shell is merged and live at https://kuki-galhang.pages.dev. Phone checks still open: back gesture,
  offline launch, Debug HUD.
- World Pack is merged: Raw Map Data, Map Builder, World Pack, `WorldQuery`, the Map Report and the place
  picker.
- Alignment Check: 0.31 % of road length runs inside footprints (target ≤ 3 %); no shift applied.
- The Lokchao River is 88 m outside the Tamu Core, so only one stream and no river is playable.
- Render Pack is merged: walls, roofs, Baked Lighting, Ground Raster, fog, Look Probe, CI Poses, market
  stalls, hospital trim, the golden pagoda, surface detail, sky, trees, utility poles and shadows.
  `?pose=spawn`, `busy`, `market`, `alley`, `edge` or `above` holds a CI Pose.
- Walk Controls are merged: walking from a Spawn Point beside Tamu Market, touch and desktop controls,
  Bench Walk. Trunks and poles block the player and shots.
- Cold Bench Walk on a Redmi Note 13 Pro (Adreno 710), build 2585538: 60 fps, frame p95 16.8 ms, no long
  frames, 0.7 s to load, at most 10 draw calls. One view on the loop drew 204,604 triangles, above 200k.
  Chunks are now 250 m: at most 113k triangles and 17 draw calls from any road node (computed).
- Gyro Look is merged, with a Settings Screen for touch sensitivity, Gyroscope On/Off and gyro
  sensitivity.
- Wave Survival is built: Easy, Normal and Hard against Bots, 14 Weapons, Scopes, throwables,
  Shield Wall, medkits, Kill Streaks, Enemy Airstrikes, Combat HUD, Minimap, synthesised sound and Button
  Layout with finger grips. Free Walk stays beside it. Plants are leaf cards. The gear button opens the
  Settings Screen during play.
- The game is seen in third person, over the right shoulder, with first person through a Scope or from the
  Settings Screen.
- Bots patrol the streets all over Tamu: they appear spread out, mostly ahead of the player, hunt only once
  they see or hear the player, and move back nearby when left far behind.
- Character Figures replaced the box people: the player and Bots have faces, hands, bending knees and soft
  Blob Shadows.
- Street Things, shaded eaves and the market gate, water tower and welcome sign bring the streets to life.
  The three Landmark Features stand at guessed places until the owner pins them.
- HD 3D is the default Graphics Mode, for modern mid-to-high phones and desktop browsers: golden-hour light
  and sun shadows, sky reflections, Bloom, 1024 px PBR surfaces, HD Grass, 3D vehicles, stalls, cover and
  trees, a model for every Weapon and gunfire that lights the scene, about 33 MB of HD Pack. Classic stays in
  Settings for low-spec phones.
- The owner's characters are in HD 3D: Character Select for John, Peter, Samuel and DeDee, and three Bot
  Variants, posed by the Mixamo Rig.
- The owner's Weapon Models are in HD 3D. The M4, AK and the SAC riflemen's MA1 show simple
  stand-ins until their files arrive.
- Town Cover stands all over Tamu in both Graphics Modes, and HD 3D shows the owner's Scene Models for it,
  the loot, shield, jet, UAV and banana and tropical trees. The HD Pack is about 57 MB.
- The start screen is the Home Lobby over the live street, and the shop boards carry Tamu shop names.
- Free Look turns further per swipe, a new version applies itself on the Home Lobby, the lobby rests while
  unseen, and the app has the Kuki Galhang emblem as its icon.
- Bots follow the player off the road and hold fire when cover or smoke comes up, a far-off blast no longer
  breaks Game Sound, and a dropped HD Pack model download is tried once more.
- HD 3D no longer smooths the canvas twice and builds its shaders without stalling the loading screen, the
  Wake Lock keeps the screen on in play, and a Free Look swipe of about 340 dp goes all the way round.
- The Squad fights beside the player in every battle: the three Playable Characters not picked, in loose
  formation, DOWN and revived by holding REVIVE.
- The Home Lobby has Mode Tabs, and the Outpost, the first Story Mission, is fought at the South Checkpoint.
- The Rescue Story Mission frees DeDee from the Police Station's Lockup and escorts her out.
- The Tactical Map, from a tap on the Minimap or M, takes a Waypoint Pin, and the Story Missions mark their
  objective on screen. Dragging it redraws once a frame, and right clicks and cancelled taps do nothing.
- Health bars float over the Squad and nearby enemies, standing Squadmates idle each their own way, one 0.8 m
  jump serves fights and Free Walk, Free Walk shows only Jump and Free Look, the Home Lobby goes full screen,
  and the South Checkpoint's sign is in Burmese and English.
- Squadmates with nothing to shoot move round the player for an angle on enemies behind cover, and fall back
  when badly hurt; DeDee keeps out of it. Health bars stay hidden behind Smoke, Shield Walls and screens, and
  a DOWN mate's REVIVE marker stays at the screen edge.
- The README introduces the game, with HD 3D screenshots of the Home Lobby, an Outpost fight and the Tactical
  Map in `docs/screenshots/`.
- Next: the phone checks below, then Difficulty and controls from what they show.

## Phone checks waiting

Collected so they can be done in one sitting, on the owner's Redmi Note 13 Pro unless said otherwise.

- [ ] Gyro Look follows the phone the right way in both landscape directions; the sensitivity feels right
- [ ] Floating Joystick and Look Drag together, no lag felt; Fire and Look Drag together
- [ ] The Squad stays out of the way and out of the camera; holding REVIVE with a thumb is comfortable, and
      HD 3D keeps its frame rate with all three beside the player
- [ ] Each Scope from red dot to 8× looks and aims well; Scope sensitivity feels right
- [ ] Throws, RPG and Mortar feel right
- [ ] Every button's picture is clear at a glance, and Fire, Scope and the Weapon Slots are easy to reach
- [ ] Jump and prone feel right, and the buttons under the right thumb are not hit by mistake
- [ ] Health bars read well without cluttering a full wave, and Free Walk's two buttons feel right
- [ ] Squadmates taking angles help without drifting off or blocking the view, and hurt ones fall back
- [ ] The full screen button works, and the sign's Burmese reads clearly from the road
- [ ] Peek left and right is easy to reach and the lean looks right; shooting from behind a corner or tree works
- [ ] The third-person view is comfortable: the figure does not hide the target, and passing walls and thick trees feels smooth
- [ ] Shots hit what the crosshair covers; hugging a corner shows the red × and the wall takes the shot
- [ ] Peeking left moves the view over the left shoulder; lying down you can still see ahead
- [ ] "First person view" in Settings switches straight away, and a Scope looks in first person
- [ ] Trees and poles stop the player cleanly: no getting stuck beside them, and walking past stays easy
- [ ] 3 and 4 finger grips work with several fingers at once; dragging and resizing buttons on the phone
- [ ] Easy is relaxed, Normal fair, Hard hard
- [ ] Outpost: the breach, the yard and the flag play well on each Difficulty, nobody gets stuck in the
      compound, and HD 3D stays smooth there
- [ ] Rescue: the gate, the Lockup and the escort play well on each Difficulty, DeDee keeps up, and HD 3D stays
      smooth there
- [ ] The Tactical Map opens with one tap, pinching, dragging and pinning feel right, its names read well, and
      the objective waypoint stays readable without covering the aim
- [ ] Sounds play, and stop when the app is in the background
- [ ] Trees look right
- [ ] The player and Bots look like people, and Bots stand out at a distance
- [ ] Battle during a full wave stays smooth; Bench Walk still 60 fps (`?bench=1`)
- [ ] Walking or sprinting across Tamu meets Bots in new streets, none appear in plain view, and the last few of
  a wave come to the player
- [ ] 10 min free walk, then the `?bench=1` "10 min" Copy JSON
- [ ] Notification shade, home and app switch ×5: joystick never stuck
- [ ] 10 min: no exit by back gesture, no stuck spot, no pass through a wall
- [ ] Airplane mode: the app starts and the Credits Screen opens
- [ ] A low-end phone (3–4 GB RAM), if one is at hand
- [ ] HD 3D: does it look high-end? Golden light, shadows, reflections, grass, stream, vehicles, stalls, trees
- [ ] HD 3D Weapons look right in third and first person; muzzle flashes and blasts glow without glare
- [ ] HD 3D runs on an iPhone 12 or newer: first-open download, no tab reload, smooth in a full wave
- [ ] HD Bots in a full wave: do the three looks stand out from walls and ground, and stay smooth?
- [ ] Home Lobby: nothing clips on the phone held sideways, the figure idles smoothly and the battery holds
- [ ] Free Look: a short swipe looks behind, a long one goes all the way round, and it is not too fast
- [ ] The screen stays on through a long fight without touching it, and dims as usual on Pause
- [ ] HD 3D edges look as smooth as before, and the first Bots come into view without a stutter
- [ ] After the next release, the installed app moves to it from the Home Lobby and shows the new icon
- [ ] Character Select: each character looks right walking, aiming, crouched, prone and falling
- [ ] iPhone 12: a full wave with the characters does not close the tab (textures about 100 MB on the GPU)
- [ ] Weapon Models in the hands: each sits right, aims down its sights, flashes at the barrel; switching is quick
- [ ] HD 3D Bench Walk (`?bench=1`) beside the Classic one (`?bench=1&hd=0`): frame p95 and heat
- [ ] First open downloads HD 3D with a progress bar; it starts in airplane mode; Settings switches to
  Classic and back

- [ ] Street Detail appearing at about 100 m is not distracting while sprinting
- [ ] Frame p95 stays ≤ 20 ms in a full wave by the market, with the new street life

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
   - Every Landmark Override matches one footprint; Neutral Sites flagged; Spawn Points in every 500 m square
     that has a road.
3. **Render Pack** — `work/tamu-render-pack`
   - Map Builder writes the Render Pack and Ground Raster; the city renders with Baked Lighting and fog.
   - At every CI Pose: draw calls ≤ 25, triangles ≤ 200k, no inside-out wall, no z-fighting.
   - Look Probe names the building in the crosshair; pack sizes within budget.
4. **Walk Controls** — `work/player-controls-collision`
   - Floating Joystick, Edge Sprint, Look Drag, Input Reset, Desktop Controls.
   - The player starts at a Spawn Point and slides along Collision Rings through `moveCircle`.
   - Bench Walk with Copy JSON; `e2e` walks with keyboard and with two-finger touch.

Then run the Walk-Test on real phones (TESTING.md › Phone bench).

## Walk-Test Exit Criteria

Every row must pass on both phones. A failing row is fixed on a branch named for that feature, followed
by a new Bench Walk.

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

- **Wave Survival**: the player and their Squad against waves of Bots. Bots spawn at Road Graph nodes
  35–120 m (straight line) from the player, never near a Neutral Site.
- Done when Wave Survival is playable offline and the Walk-Test Exit Criteria still pass during a full wave.

## Expansion Milestone

- **Story Missions**: fought from the Home Lobby's Mode Tabs: the Outpost, then Rescue. No 3D cutscenes; no
  target or objective at a Neutral Site. Radio Text and more missions later.
- **Room Code Multiplayer** (optional): rooms joined by code, one Cloudflare Durable Object per room,
  WebSockets. Not WebRTC peer-to-peer: Myanmar 4G sits behind carrier-grade NAT.

## Open owner decisions

- Locations of the places of worship listed as `unplaced` in `data/neutral-sites.json`: the owner picks
  them in `pick.html`, or they are added to OpenStreetMap.
- Which school compound is which, and the looks of banks and other landmarks.
- The exact places of the market gate, the water tower and the welcome sign (guesses in
  `data/landmarks.json`), and of the monastery gate, which is not drawn yet.
- The hospital compound: OpenStreetMap building outlines and Microsoft footprints show different layouts;
  which one is right.
- Which low-end reference phone the Walk-Test uses.
- The code licence (the packs are ODbL either way).
- Whether Wave Survival needs a last wave; today waves go on.
- The production domain (the Pages project is `kuki-galhang` for now).

## Risks

- The Bot Variants are named after real armed groups in a public game set in a real town. No group name is
  shown on screen, but the looks and the public repository say them, which could draw unwanted attention to
  the owner or players in Myanmar.
- The character models come from Tripo3D. Its terms of 13 November 2026 let anyone use free-plan output
  without attribution and leave paid output to its maker, but its help pages still call free-plan models
  non-commercial; the owner should note which plan made them before the game earns anything.
- Microsoft footprints and OSM roads may be offset by metres; the Alignment Check measures it before the
  Render Pack is built.
- Low-end phones throttle after ~10 min; the third Bench Walk is the number that counts.
- iOS Safari has no fullscreen on iPhone and keeps home-screen storage apart from Safari's; tested after
  Android.
- Cloudflare may not compress `.bin`; the `deploy` job checks `content-encoding` (TESTING.md).
