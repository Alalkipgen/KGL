<p align="center">
  <img src="public/icons/icon-192.png" width="112" height="112" alt="Kuki Galhang emblem">
</p>

<h1 align="center">Kuki Galhang</h1>

<p align="center">
  An offline-first 3D tactical shooter built on real-world street and building data — right in your browser.
</p>

<p align="center">
  <img src="https://img.shields.io/badge/PWA-Offline%20Ready-22c55e" alt="Offline Ready PWA">
  <img src="https://img.shields.io/badge/platforms-Android%20%C2%B7%20iOS%20%C2%B7%20Desktop-informational" alt="Platforms: Android, iOS, Desktop">
  <img src="https://img.shields.io/badge/ads-none-14b8a6" alt="No ads">
  <a href="https://github.com/Alalkipgen/KGL/actions/workflows/ci.yml"><img src="https://github.com/Alalkipgen/KGL/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="MIT license"></a>
</p>

<p align="center">
  <a href="https://kuki-galhang.pages.dev"><img src="https://img.shields.io/badge/Play-Kuki_Galhang-d97706?style=for-the-badge" alt="Play Kuki Galhang"></a><br>
  <sub>Browser PWA · offline ready · no APK, no app store, no ads, no account, no tracking</sub>
</p>

<p align="center">
  <a href="#whats-in-the-game">Features</a>
  ·
  <a href="#screenshots">Screenshots</a>
  ·
  <a href="#play--install">Play &amp; install</a>
  ·
  <a href="#build-from-source">Build</a>
</p>

## What's in the game

| | |
|---|---|
| **Real-world town map** | Built from OpenStreetMap roads and Microsoft building footprints — 4,941 buildings, central market, hospital, school, golden pagoda, 41 local shop signs, and Neutral Sites around places of worship. |
| **Live 3D Home Lobby** | Four-corner frosted-glass lobby over a live golden-hour street, with **Mode Tabs** for Battle, Outpost and Rescue and a difficulty pick above **Play**. |
| **Wave Survival & Free Walk** | Battle waves on **Easy**, **Normal**, and **Hard** (up to 20 bots alive at once) with 14 weapons, throwables, Shield Wall, UAV sweeps, and Airstrikes — or **Free Walk** (Battle tab) to explore without combat. |
| **Story Missions** | **Outpost:** breach the South Checkpoint, hold the yard against reinforcements, then take the flag. **Rescue:** breach the Police Station, hold **OPEN CELL** to free the captive, and escort them to the Extraction Zone. |
| **4-Man Squad & REVIVE** | Three Squadmates fight beside you (in the Rescue, the third joins once freed): they hold formation, step out for clear angles, and fall back when badly hurt. Hold **REVIVE** beside a **DOWN** Squadmate before the countdown runs out. |
| **Tactical Map & Objective Waypoints** | Tap the Minimap (or press **M**) for the expandable whole-town **Tactical Map** with named places, the Squad, spotted bots and a **Waypoint Pin**; Story Missions add a 3D **Objective Waypoint** with the distance to the next spot. |
| **HD 3D & Classic** | **HD 3D** by default (`1024×1024` PBR textures, `EXT_meshopt_compression` + `KTX2`, `2048×2048` sun shadows, ACES bloom, 4× MSAA); **Classic** in Settings for weaker phones, also used automatically if HD 3D cannot load. |
| **Mobile-first controls** | Over-the-shoulder TPP and FPP/Scope views, customizable 2, 3, or 4-finger touch HUD, Gyroscope aiming, 360° Free Look, Peek Left/Right, weapon holster, Auto-Fire & Aim Assist toggles, and screen Wake Lock in play. |
| **Offline PWA** | Precaches the app and map (~6.8 MB) plus the HD 3D pack (~58.7 MB) in the Cache API so it starts and plays in airplane mode; updates apply cleanly on the Home Lobby. |

## Screenshots

<p align="center">
  <img src="docs/screenshots/lobby.webp" width="100%" alt="The Home Lobby in HD 3D: a fighter on a golden-hour market street, with character select, the Mode Tabs, difficulty and Play">
  <br>
  <sub>Live 3D Home Lobby with the Battle, Outpost and Rescue Mode Tabs.</sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/combat.webp" width="100%" alt="Outpost in HD 3D: firing at the South Checkpoint beside a Squadmate, with the Objective Waypoint, Squad bars, Minimap and touch controls">
      <br>
      <sub>Outpost: breaching the South Checkpoint with the Squad.</sub>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/tactical-map.webp" width="100%" alt="The Tactical Map open during a fight: the whole town with named places, the player and Squad, and a Waypoint Pin">
      <br>
      <sub>Tactical Map: named places and a Waypoint Pin over the whole town.</sub>
    </td>
  </tr>
</table>


## Play & install

Kuki Galhang ships strictly as a **Browser Progressive Web App** — there is no `.apk` or native wrapper.

1. Open **[kuki-galhang.pages.dev](https://kuki-galhang.pages.dev)** in Chrome (Android / Desktop) or Safari (iOS).
2. Tap **Install app** (Chrome) or **Share → Add to Home Screen** (Safari) for fullscreen landscape play.
3. On first visit, the **HD 3D** pack (~58.7 MB) downloads into the browser cache with a progress bar. Once **Offline Ready** appears in the lobby, the game runs with no connection. You can switch between **HD 3D** and **Classic** anytime in **Settings → Graphics**.

## Privacy & boundaries

- Kuki Galhang has **no ads, no account, no server, and no tracking**.
- Settings, best scores, selected character, and custom button layouts stay only on your device.
- The browser goes online only to check for app updates or download the HD 3D pack into local cache.

## Build from source

Requires **Node.js 24 or newer** (Three.js `0.188.0`, TypeScript, Vite `8`, Workbox PWA).

```sh
npm install
npm run map              # build the town map packs (needed once before dev or build)
npm run dev              # local Vite dev server
npm run typecheck        # tsc --noEmit
npm run lint             # eslint
npm test                 # vitest unit & simulation tests
npm run build            # production PWA bundle
npm run check-build      # enforce JS, Precache, HD Pack, VRAM & triangle budgets
npm run e2e              # Playwright smoke tests (first: npx playwright install chromium)
npm run offline          # Playwright offline service-worker checks
```

Map and HD 3D asset pipelines:

```sh
npm run map:fetch        # rebuild town map packs from fresh OpenStreetMap data
npm run hd-pack          # compress & pack HD 3D GLBs (meshopt + KTX2)
```

See [docs/TESTING.md](docs/TESTING.md) for the full CI workflows, budgets, and phone bench checks.

## Documents

| Read | For |
|---|---|
| [AGENTS.md](AGENTS.md) | rules for anyone (or any agent) changing the code |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | engine modules, rendering, map & HD pack pipeline |
| [docs/DESIGN.md](docs/DESIGN.md) | gameplay, controls, visual palette, and HUD rules |
| [docs/DECISIONS.md](docs/DECISIONS.md) | settled decisions and why |
| [docs/PLAN.md](docs/PLAN.md) | status, open phone checks and exit criteria |
| [docs/GLOSSARY.md](docs/GLOSSARY.md) | feature names and terminology |
| [docs/TESTING.md](docs/TESTING.md) | test commands, CI workflows, and offline checks |

## Licence & attribution

The application **code** is released under the [MIT License](LICENSE).

- The Kuki Galhang emblem and icons (`public/icons/`) are not under the MIT licence: they belong to the owner and may not be reused by other projects without permission.
- Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, Open Database License (ODbL).
- Building footprints: Microsoft Global ML Building Footprints (ODbL).
- Some places of worship: Overture Maps Foundation (Meta), CDLA-Permissive-2.0.
- The HD 3D characters, weapons and throwables, gear, air support, cover, vehicle, house, station, tree and tower models supplied by the owner were made with Tripo3D and are **not** CC0. Other HD 3D assets are CC0: models by Quaternius and AliceCassie, textures from ambientCG (see [public/hd-pack/v2/LICENSES.txt](public/hd-pack/v2/LICENSES.txt)).
