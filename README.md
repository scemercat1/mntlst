# Rădăuți

A 3D walk-and-ride game in the real streets of Rădăuți, Bucovina: from the cathedral in Piața Unirii
up Strada 1 Mai, down to the Hipodrom, where your tent is and where June and Capi wait for you.

*A Chaos Cat game.*

## How to play

| | Computer | Phone |
| --- | --- | --- |
| Move | `W A S D` / arrows, or **click where to go** | on-screen arrows, or **tap where to go** |
| Run (walking) · brake (scooter) | `Shift` (or `Space` to brake) | **RUN** |
| Kukirin scooter on / off | `F` | 🛴 |
| Horn (on the scooter) | `H` | 📯 |
| Talk, shop, pick up, deliver, pet | **click** the person, shop or pet (or `E` when near) | **tap** it (or **E**) |
| Phone (map, Gloves, missions, My Day) | `Tab` · `M` for the map | 📱 |
| Look around | drag · mouse wheel to zoom | drag |
| Menu | `Esc` | ☰ |

- Like in The Lemon Garden, click or tap a person, a shop or June and Capi: you walk there and act. On the scooter, tap a place and it drives you there. Labels show next to the mouse.
- You start in **Piața Unirii** with **$1000** and a **Kukirin** electric scooter (45 km/h).
- Keep the **hunger** bar up: buy food in the real shops and restaurants (round icons):
  ciorbă rădăuțeană at Restaurant Național, shaorma at Mesopotamia, covrigi at the bakeries…
- **Talk to the townsfolk**: everyone has a name, an age, a job and a mood, and answers with AI,
  in Romanian or English.
- **Gloves**: in the phone, become a courier, take orders from Restaurant Național, Orso Bruno,
  Mesopotamia and the other restaurants, and deliver them to people's homes. Fast deliveries get tips.
- **Missions**: seven starter missions show you the town, your camp and Gloves.
- **Fast travel**: tap a place on the phone map. Tap anywhere else to set a waypoint.
- **Save progress**: the game saves on your device. Sign in with your **My Day** account
  (the same as in The Lemon Garden) to keep it in the cloud.
- **Sounds**: footsteps (different on asphalt and grass), birds by day and crickets at night, the cathedral bells striking the hour, June and Capi at the camp, the scooter's motor, horn and beeps, the shop door bell and the crowd in Piața Unirii and Piața Centrală. Soft background music can be turned off in **Settings**. Everything is generated in the game, with no audio files.
- **Intro video**: put a file named `intro.mp4` next to `index.html` and it plays after the logos.
  Without it, the intro skips straight to the menu.

## Windows .exe

Every update on `main` builds **Radauti-x.y.z.exe**: open **Releases** on the right of the repository page,
download the `.exe` and double-click it. The first time Windows may say "Windows protected your PC":
choose **More info → Run anyway** (the app is not signed).

To build it yourself: `npm install`, then `npm run dist` (on Windows). `npm start` runs it without building.

## Website version

Turn on **Settings → Pages → Deploy from a branch → main / (root)**. On a website the townsfolk can only answer
with AI if the AI proxy sends CORS headers (the .exe does not need them).

## My Day saves

Cloud saves go to the Firestore collection `radautiSaves/{uid}` (the Lemon Garden save is not touched).
The Firestore rules need:

```
match /radautiSaves/{uid} {
  allow read, write: if request.auth != null && request.auth.uid == uid;
}
```

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page, intro, menus, HUD, phone, panels, boot loader |
| `game.js` | The whole game |
| `myday.js` | My Day sign in, sign up and cloud save (Firebase REST) |
| `data/radauti.osm` | The OpenStreetMap export of the town |
| `tools/osm_to_json.py` | Turns the export into `data/radauti.json` |
| `assets/` | June and Capi's photos |
| `vendor/three.module.min.js` | Three.js r160 (MIT) |
| `electron/`, `package.json` | The desktop app |
| `DESIGN.md` | Look, rules and how the systems work |

Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, available under the
Open Database License (ODbL 1.0).
