# Design

How Kuki Galhang looks, feels and reads on a phone in landscape. Start values marked *tune* are set
during the Walk-Test and recorded here when they change. Names follow [GLOSSARY.md](GLOSSARY.md).

## Screen

- Landscape only. In portrait a full-screen card says "Rotate your phone".
- Tap to Start requests fullscreen, then `screen.orientation.lock('landscape')` (Android only works in
  fullscreen); the installed app gets landscape from the manifest. iPhone has no Fullscreen API, so
  Safari's bars stay; layouts must work at `100dvh` with them.
- A button at the Home Lobby's top right goes full screen and back. It is left out where the browser cannot
  and in the installed app, which fills the screen already.
- `viewport-fit=cover`; every control sits inside `env(safe-area-inset-*)` plus its own inset.
- On `html`, `body`, the canvas and every overlay: `touch-action: none`, `user-select: none`,
  `-webkit-touch-callout: none`, `overscroll-behavior: none`. `contextmenu` is prevented.
- Resize work (Pixel Cap, FOV) runs once per resize or rotation, debounced 150 ms.

## Touch layout

```text
┌──────────────────────────────────────────────────────────────┐
│ [Debug HUD, ?debug=1]                            [Offline] [II]│
│                                                              │
│      Floating Joystick zone      │        Look Drag zone       │
│      left 45 %, ≥ 32 dp from     │        right 55 %           │
│      left, top and bottom edges  │                             │
└──────────────────────────────────────────────────────────────┘
```

- **Edge insets.** Nothing that takes a drag starts within 32 dp of a screen edge: Android's back gesture
  and iOS's home indicator live there. Back Guard catches the back gesture that still gets through.
- **Pointer routing.** A pointer's role is fixed at `pointerdown` by where it lands and kept until `pointerup`
  or `pointercancel`, wherever it moves. Each role holds one `pointerId`; `setPointerCapture` on start.
  In the Combat Milestone a pointer that starts on Fire also drives Look Drag.
- **Floating Joystick.** Rests bottom left as a hint and moves under the thumb; radius 60 dp; radial dead
  zone 12 %; output linear past the dead zone. Base ring and knob at 40 % opacity, 80 % while held. Hidden
  with a mouse.
- **Edge Sprint.** Sprint while the knob is ≥ 90 % out and within 45° of forward; stop below 80 %. The
  ring brightens while sprinting.
- **Look Drag.** 0.22° per dp (*tune*), scaled by the touch sensitivity in the Settings Screen (10 to
  300 %), pitch clamped to ±80°, no smoothing, no acceleration; deltas summed and applied once per frame.
  Mouse look is 0.12° per pixel (*tune*).
- **Settings Screen.** Opens from Tap to Start, Pause and the gear button during play: touch sensitivity,
  Gyroscope On/Off, gyro sensitivity, First person view, Scope sensitivity, Auto Fire (off to start), Aim
  Assist (on to start), sound and Button Layout, all kept on the phone, sensitivities 100 % to start.
- **Combat buttons** (Wave Survival). Round see-through buttons with pictures, placed as popular phone
  shooters place them. Fire (a cartridge) on the right, under the thumb, also drags the look. Scope (a
  crosshair with corner marks) sits above and right of it, with a small round button beside it that shows
  the fitted Scope and changes it. Jump, crouch and prone run along the bottom right corner; reload,
  Shield Wall and Airstrike ring Fire. The two Weapon Slots sit bottom middle, with the medkit to their
  left, the backpack that opens the picker beside them, and the throwable with its change tab to their
  right; counts show in each button's corner. The Free Look eye sits upper right, above Fire's ring and
  left of the Scope button. The two Peek buttons sit on the left above the joystick, or
  beside the Minimap on short screens. A finger on Fire gives the look to a new drag, so claw grips
  can hold Fire and aim. Left Fire sits under the left forefinger when on. All pictures are our own
  drawings.
- **REVIVE.** Beside a DOWN Squadmate, a Hold REVIVE button with its name appears low in the middle and fills
  while held; E or F does the same with a keyboard, and does nothing else meanwhile.
- **Free Look.** Hold the eye button and drag: the camera circles the player all the way round while the
  player keeps facing, walking and aiming the same way, so the Floating Joystick still works. It tips ±60°
  (*tune*), walls and the ground pull it in as ever, and the crosshair hides meanwhile. Letting go, firing,
  a Scope or first person swing it back in a fraction of a second. Third person only. A touch drag turns it
  4.8 times as far as Look Drag sideways (about 1° per dp: 170 dp looks behind, 340 dp goes all the way
  round) and 2.8 times as far up and down (*tune*).
- **Wake Lock.** The screen stays on while a walk or fight is played, and may dim again on Pause, the Game
  Over Screen and the Home Lobby. Where the browser cannot, nothing is said.
- **Button Layout.** "Customize buttons" in the Settings Screen: drag any button or the Minimap, set size
  (60–180 %) and opacity (20–100 %), hide all but Fire, or start from a 2, 3 or 4 finger grip. The editor
  panel drags out of the way. Kept on the phone.
- **Gyro Look.** Turning the phone turns the camera, added to Look Drag. Off until turned on; gyro
  sensitivity is 10 to 400 % camera turn per phone turn (*tune*). Rates under 1.5°/s are eased
  off, so a resting hand does not drift. Ignored while paused.
- **Input Reset.** `pointercancel`, `lostpointercapture`, `blur` and `visibilitychange` clear every
  pointer and the Intent, so nothing keeps running after a notification shade, app switch or call.
- **Desktop Controls.** WASD to move, Shift to sprint, mouse look with Pointer Lock (click to lock; Esc
  releases and opens Pause). Single mouse deltas above 200 px are dropped as spikes. Holding Alt is Free
  Look. In Wave Survival: left
  button fires, right button or Q aims, digits and wheel pick Weapons, R reload, G throw, T next
  throwable, E next Scope, Space jump, C crouch, Z prone, H and J peek left and right, F medkit, V Shield Wall,
  B Airstrike, X previous Weapon, ` (backquote) holster. M opens and closes the Tactical Map in any fight; Esc
  closes it before it would pause.

## Movement

| Value | Start |
|---|---|
| Eye height | 1.7 m |
| Player radius | 0.4 m |
| Walk speed | 3.5 m/s (*tune*) |
| Sprint speed | 6.0 m/s (*tune*) |
| Holstered, standing | +15 % (*tune*) |

Crouching lowers the eye to 1.15 m and lying prone to 0.45 m; crouching, prone, aiming and healing slow the
walk, and crouching and prone steady the aim and make the player harder to hit. A jump, the same in fights
and Free Walk, rises 0.8 m and lands after 0.67 s, with no second jump in the air; pressing jump while low
only stands up. No head bob and no camera shake.

Peek moves the head 0.6 m out to that side and tips the view 10°, stopping short of walls and trunks; tapping
the same button again stands straight. Shots, throws and Bot sight use the head, so the body can stay behind
cover, and a peeking player is a little harder to hit. Lying down, jumping and sprinting end it.

## Camera

Third person by default, as popular phone shooters have it: the player's figure stands left of the
crosshair, seen from over the right shoulder. In Free Walk it carries no Weapon, and the only buttons are
Jump and Free Look, where the Button Layout puts them; First person view leaves out Free Look. In HD 3D a
Squadmate standing idle breathes out of step with the others and glances about with its head and Weapon.

**Character Figures.** People have round limbs, a face with eyes, nose and ears, hair, hands and boots, and
stand on a soft Blob Shadow. The player wears a teal jacket, blue-grey trousers and a small brown pack, and
swings its arms and bends its knees walking. Bots wear a vest with pouches, a cap with an orange band and an
orange scarf, so they never read as a townsperson; each kind has its own cloth colour and size.

| Value | Start |
|---|---|
| Shoulder point | 0.45 m right of the head, 0.3 m above eye height, 0.45 m lying down (*tune*) |
| Camera behind the shoulder point | 2.8 m standing, 2.5 m prone, 3.1 m sprinting (*tune*) |

Walls and the ground pull the camera in at once and let it back out smoothly; closer than 0.75 m it looks
through the eyes until there is 1 m again. Thick trees behind the player ease it in too, to no closer than
1.2 m, so a trunk never fills the view; poles are too thin to matter. Peeking left moves it over the left shoulder. Through a Scope, or
with "First person view" on, it is first person.

In third person, what the crosshair covers gets hit, unless a wall within 5 m of the muzzle is in the way:
then the shot stops on that wall, and the crosshair turns into a red ×.

## Home Lobby

The start screen is the live town: the player's figure stands on the market street by the Spawn Point,
facing the camera and the low sun, left of centre with room above the head, and the camera drifts slightly.
Only the edges are shaded. Top left, the title between corner brackets, underlined in amber. Top right, the
Graphics Mode with Offline Ready, then full screen, Settings and Credits. Bottom left, Character Select. Bottom right,
the Mode Tabs Battle, Outpost and Rescue, then Easy, Normal (chosen at first), Hard or, on Battle only, Free
Walk, above Play. On the Rescue tab DeDee is captive: her card turns grey under a CAPTIVE badge, and if she
was chosen the last other pick takes over, with the notice "DeDee is captive — switched to John". Play puts the
camera back behind the player.
The Bench Walk keeps its one Tap to Start. The camera stops moving, keeping the last picture, while Settings
or Credits is open, the page is hidden or the graphics context is lost. The Loading screen shows the emblem.

## HUD

- **Free Walk.** Pause, the gear, Jump and Free Look. Everything else is the city: no Minimap, Tactical Map
  or waypoint.
- **Debug HUD** (`?debug=1`). Top left, monospace 12 dp on a 60 % black panel, refreshed at 4 Hz: fps,
  frame time p50/p95/p99, long frames > 50 ms, draw calls, triangles, render size and pixel ratio, GPU
  string, lat/lon, chunk, Look Probe (with a dot at the screen centre), the last 5 errors (kept in memory
  only).
- **Bench Walk** (`?bench=1`). A full-screen countdown, then the 90 s walk with only a progress bar; at the
  end a result card: which run it was (cold, 5 min, 10 min) and **Copy JSON**.
- **Combat HUD** (Wave Survival). Minimap top left, wave and score top middle, two Weapon Slots with
  side views and ammunition bottom middle, armour and health under them, buttons on the right. The slots are
  see-through, so the figure behind them stays visible. Tapping the
  slot not in use switches to it; tapping the one in use holsters the Weapon or draws it, both slots dim
  while holstered and the stowed one says Draw. The backpack opens the picker with every Weapon, and the
  pick fills the slot in use. The round Scope button opens the Scopes. Hit marks, a red arc toward
  whoever hit, and an Enemy Airstrike warning with red rings on the ground.
- **Squad.** A chip per Squadmate under the wave and score: name, health bar and, while DOWN, the seconds left,
  or OUT once it bled out. A pulsing REVIVE marker with the countdown floats over each DOWN one, kept at the
  screen's edge when it is off to a side or above. For one behind the camera it waits at the side to turn to,
  gliding to the bottom middle as it nears straight back; it hides under the Tactical Map and once the fight is
  over. Squadmates show on the Minimap. In the Rescue, DeDee's marker is larger and reads REVIVE DeDee. The
  Offline Ready badge is the Bench Walk's alone; play is kept clear of it.
- **Health bars.** A green bar with its name floats over each Squadmate standing in view, and a red bar over
  each enemy in clear sight within 22 m (*tune*), or farther once hit; never through a wall, trunk, smoke or
  Shield Wall. Bars keep clear of the screen's edges, and hide under the Tactical Map, through a Scope and
  once the fight is over.
- **Tactical Map** (fights only). A tap on the Minimap, or M, puts the whole town over the middle of the
  screen, north up, drawn from the Ground Raster. Pinch or the wheel zooms (up to 2.5 px per metre), a drag
  pans, + and − step, Center comes back to the player at four times the whole-town view (*tune*). Named places:
  Tamu Market, Tamu General Hospital, B.E.H.S (1), Police Station and South Checkpoint, moved aside with a
  leader line where they would overlap. It shows the player's arrow, the Squad in green-cyan (flashing
  amber-red while DOWN), spotted or UAV-swept Bots, Enemy Airstrike circles, and the objective as a gold-blue
  diamond with a dashed line to it. A tap drops the Waypoint Pin or moves it; a tap on it takes it away. The
  pin and the objective show on the Minimap too, as arrows on its rim beyond its 75 m. ×, a tap outside, M or
  Esc closes it. Its touches stay off the game and only the main mouse button drags or pins; the fight goes on
  underneath, and the player stands still. A drag or the wheel redraws it at most once a frame.
- **Objective Waypoint** (Story Missions). A gold-blue diamond over the next spot with its name and distance:
  Outpost BREACH CHECKPOINT, CLEAR YARD, CAPTURE FLAG; Rescue RESCUE DeDee, OPEN CELL, EXTRACTION PICKUP.
  Out of view it becomes an arrow round the middle of the screen pointing the way, up or down for a spot above
  or below the view. It fades over the crosshair and hides through a Scope, within 2.5 m, under the Tactical
  Map, on Pause and at the end.

## Squad

Squadmates need no orders; every number here is *tune*.

- **Formation.** Loose places off the player's flanks, clear of the strip between the camera and the aim, low
  cover when fighting, and bursts on Bots in sight.
- **Angles.** With no Bot in sight and one within 35 m of the player, a Squadmate steps 3.5–7.5 m out to a side,
  past a corner or wall end, for a clear line on it, favouring cover and keeping 2 m from the others. It holds
  the angle while it has a target, gives it up once that Bot is out of sight or over 32 m from the spot, and
  comes back once the spot is over 10 m from the player, or itself over 12 m, or the player aims past it, or a
  Shield Wall cuts the way.
- **Low health.** Under 45 it falls back close to the player, out of the nearest Bot's sight where it can,
  crouches when still and fires only on what it sees from there, until it is back to 70.
- **Escort.** DeDee in the Rescue never goes looking for angles: she stays in formation and shoots what she
  sees.

## Outpost

The first Story Mission, on the highway south of the welcome sign. The player and Squad start about 45 m south
of the boom gate behind roadside cover.

- **The compound.** Red-and-cream boom gate, a gantry sign reading တမူးမြို့အဝင် စစ်ဆေးရေးဂိတ် · ရပ် over
  TAMU SOUTH CHECKPOINT · STOP, barbed wire
  with a gap on each flank, two Watchtowers, sandbag bunkers, barriers, drums, pickups, a stilt house and
  shophouses, the Myanmar flag on its pole and the amber Capture Ring.
- **Phases.** OBJ: BREACH THE SOUTH CHECKPOINT, then OBJ: HOLD THE YARD · CLEAR REINFORCEMENTS, then
  OBJ: CAPTURE FLAGPOLE with a bar that says CAPTURING or CONTESTED. The Minimap, Tactical Map and Objective
  Waypoint mark the objective.
- **Difficulty.** Enemy health and aim at 75 %, 100 % or 125 % of Normal; reinforcements in twos every 6 s or
  4.5 s, or in threes every 4 s; fewer drops and yard supplies on harder fights, and one medkit more on Easy,
  one fewer on Hard.
- **End.** The flag taken and no enemy within 16 m: OUTPOST CAPTURED with time, kills, revives and
  Difficulty. The player down: Mission Failed.

## Rescue

The second Story Mission, at the Tamu Township Police Station across from Tamu General Hospital. The player
starts with two Squadmates near the hospital; DeDee waits in the Lockup.

- **The compound.** White walls banded in maroon, a gate of cream pillars under a navy-and-gold sign reading
  TAMU TOWNSHIP POLICE STATION, the cream station house with its rust roof, the Lockup on the left with its grey
  block walls, zinc roof, iron bars, swinging door and bench, staff quarters, a Watchtower, sandbags, drums, the
  Myanmar flag, a breach in the school side and the green Extraction Zone round a pickup by the hospital road.
- **Phases.** OBJ: BREACH POLICE STATION · RESCUE DeDee, then OBJ: OPEN DeDee’s CELL, holding OPEN CELL (button,
  E or F) within 3 m of the door for 3 s, then OBJ: ESCORT DeDee TO EXTRACTION PICKUP. The Minimap, Tactical
  Map and Objective Waypoint mark the cell, then the Extraction Zone.
- **Difficulty.** 12, 14 or 16 guards and 10, 12 or 14 reinforcements, with enemy health and aim at 75 %, 100 %
  or 125 % of Normal and at most 3, 4 or 5 firing at once.
- **End.** The player and DeDee in the Extraction Zone: DeDee RESCUED with time, kills, revives, DeDee's health
  and Difficulty. The player down, or DeDee bleeding out after 15 s DOWN: Mission Failed.

## Visual style

Low-poly, flat-shaded Tamu in hazy daylight; readable at 350 m, cheap to draw.

- **Lighting.** No real-time lights. Baked Lighting writes into vertex colours: sun high in the south-east;
  walls shaded by facing (sun side 0.95, far side 0.70, between them interpolated), roofs 1.0, fake AO
  darkening each wall from 0.6 at the ground to 1.0 at 2.5 m. Warm light on sun-side walls, cool on the
  others. Buildings and plants cast soft shadows to the north-west, painted into the Ground Raster.
- **Surface detail.** Drawn by the shader, with no textures: windows, either glass behind a white grille
  or two louvred shutters, some open; plank boards on market sheds and timber houses; corrugation, sheet
  joints and rust on metal roofs; uneven paint, rain streaks and mud at the foot of walls. Each house has
  one door facing its street, and some street fronts a corrugated shop awning.
- **Fog.** Linear, 120 m → 350 m, colour = horizon = pale haze blue-grey. Camera far = fog end, so
  nothing pops at the far plane. Street Detail appears only within 100 m.
- **Sky.** A blue gradient with still heaped clouds and two ridges of blue-grey hills, higher to the west,
  fading into the fog colour at the horizon. Edges are antialiased.
- **Plants and poles**, from the owner's street photos, as leaf cards from the Leaf Atlas: big shade trees with broad crowns along the
  streets, trees, bananas, bamboo and toddy palms in yards and groves, and concrete utility poles with
  sagging wires. Trunks and poles block the player and stop shots, sight and grenades; leaves and wires do
  not.
- **Street life,** from the owner's photos and videos: motorbikes outside shops, green tuk-tuks and yellow
  trucks loaded with sacks on the road shoulders, cows, vendors under coloured umbrellas by the market,
  vegetables on the open stalls, painted shop name boards with the owner's Tamu shop names, upstairs
  balconies, red-white posts by the water. No brand logo, face or number plate.
- **Buildings.** 1 storey under 80 m², 1–2 storeys under 250 m², 2–3 above, picked by the stable hash;
  3.0 m per storey plus 0.1–0.4 m jitter. Walls from a palette of cream, white, pale yellow, pale green
  and timber brown.
- **Tamu roofs.** Corrugated metal dominates: rust red and zinc grey, some faded blue and green.
  Near-rectangular footprints up to 150 m², or up to 14 m wide, get a gable or hip roof fitted to their
  oriented box (rise 1.2–2.0 m by hash, more on very wide halls); larger or irregular footprints get a flat
  roof with a 0.3 m parapet. A Landmark Override can set the roof shape and colour.
- **Landmarks.** Landmark Overrides set height and colour for buildings and compounds the owner names
  (market, hospital, school, pagoda). A pagoda or other religious building keeps its look but stays a
  Neutral Site.
- **Tamu Market**, from the owner's photos: long one-storey wooden sheds with tall gabled roofs of grey and
  rust corrugated metal, pale mint walls, red-brown posts, green awnings and tarpaulins, sunshades in the
  lanes; an entrance gate with a yellow peaked top on a grey and a dark red pillar, under a green sign
  reading မြို့နယ်စည်ပင်သာယာဈေး တမူးမြို့. **Water tower** near the market: a green tank and cabin on a
  braced steel frame. **Welcome sign** on the main road from the south: a gold-framed green oval on white
  posts behind a white railing. **Hospital**, from news photos: one
  storey, cream walls, maroon trim, white window grilles, dark roof. **Golden pagoda**: a red-brown base
  and an eight-sided gold stupa. Photos are references only and are not kept in the repository.
- **Ground Raster.** Ground dry olive green with soft darker and lighter patches, packed earth around
  buildings; roads grey asphalt, lighter on smaller streets, with red-earth shoulders and grass verges;
  service roads dusty grey-brown, tracks and paths dusty tan, water muddy olive. Road widths by class: 8,
  7, 6, 4.5, 3 and 2 m. The primary road has a white dashed centre line. The shader adds earth and grass
  grain.
- **Colour space.** Palettes are authored in sRGB and converted to linear by Map Builder; the Ground Raster
  texture is tagged sRGB.

## HD 3D

The default look: the same town and game as Classic, lit and textured like a high-end mobile shooter.

- **Golden hour.** A warm sun 28° up in the west-south-west against a deeper cool sky, long shadows across
  the streets, a warm haze to the horizon, and a soft Bloom on the sun, glints, muzzle flashes and blasts.
- **Surfaces.** PBR colour, normal and roughness from ambientCG over the Surface Codes: weathered plaster,
  planks, corrugated metal whose ridges run down the slopes and catch the sky, dark glossy windows, walls
  darkened where they meet the ground, and on the ground asphalt on roads with crumbling gravel edges,
  red-brown Tamu earth around buildings and on tracks, grass elsewhere and a rippling stream. Far ground
  fades to the textures' average colour so tiles never show.
- **Street life.** Pickups, cars, motorcycles, market stalls, crates, barrels and sandbags, and trees with
  trunks and leaves that cast their own shadows, as 3D models near the camera. Grass tufts sway underfoot.
- **Town Cover.** Sandbag bunkers, checkpoints, concrete barriers, oil drums, parked pickups, Htaw Lar Gyi and
  motorbikes, and a few wooden Tamu houses on stilts and shophouses, to fight from behind. Classic draws them
  as simple coloured boxes.
- **Loot and air.** A medkit, plate carrier or ammo crate turns and bobs where a Bot fell; the Shield Wall is
  a blast shield; an airstrike's fighter jet flies nose first; a UAV circles overhead while the UAV streak
  lasts.
- **Playable Characters.** John (the default), Peter, Samuel and DeDee, in woodland camouflage and plate carriers,
  holding the model of the Weapon in both hands: low ready, raised while aiming, kicking on each shot, across
  the chest while sprinting, crouched and prone. Standing, they breathe.
- **Weapons.** The owner's models in first and third person, aimed down their own sights, the muzzle flash
  and tracers at the end of the barrel. The Mortar stands on the ground ahead of the figure, a little to its right. Heavy Bots carry
  the light machine gun, Marksmen the sniper rifle, Rushers the SMG, and riflemen a rifle by Bot Variant.
  Thrown Frags, Molotovs and Smokes tumble, the Molotov burning and the Smoke trailing.
- **Character Select.** Four portrait cards at the bottom left of the Home Lobby; the chosen one stands in
  the lobby at once and is kept for next time.
- **HD Bots.** Three looks, mixed evenly: brown camouflage with an olive helmet and a bamboo basket; green
  field camouflage with a patrol cap; dark emerald camouflage with a black helmet and mask. They aim when
  they see the player, walk, run and fall; kinds differ by size.
- **Gunfire** is fire-coloured in both modes: a yellow-orange burst at the muzzle, golden tracers and orange
  blasts. In HD 3D it also lights the soldier, walls and ground with a short warm flash.
- **Settings.** A Graphics row, Classic or HD 3D. The first open shows the download with a progress bar.

## Audio

- None in Free Walk.
- Wave Survival: one `AudioContext`, unlocked by a tap; sounds synthesised in code, quieter and panned with
  distance; suspended when the page is hidden. The iPhone mute switch silences Web Audio; that is accepted.

## Accessibility

- Touch targets ≥ 48 dp; HUD text ≥ 14 dp with a dark outline (Debug HUD excepted).
- Never colour alone: enemy and objective markers differ in shape too.
- No head bob, camera shake or flashing by default.
- Vibration is Android-only and off by default.
- UI strings live in one table (`src/ui/strings.ts`) so another language needs no screen changes.
