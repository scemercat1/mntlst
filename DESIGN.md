# Design guide

This game shares its look, its menus, its account system and its way of working with
[The Lemon Garden](https://github.com/scemercat1/LemonGame). Keep both in step.

## Rules for every change

- The owner opens the pull request **and merges it**: every change ends with a PR and a merge.
- The game text is in **English**. Place names stay in Romanian (Piața Unirii, Mânăstirea Bogdana…).
  The townsfolk answer in the language the player writes in.
- No tool names or traces of how the code was written in files, comments or commit messages.
  The only exception is the "Made with" card in the intro, which names the code editor on purpose.
- Do not add features that were not asked for. Ask when something is unclear.
- Test with `node --check`, and with the headless Node smoke run when a change touches start-up.
- Keep everything working without a build step: plain ES modules, Three.js r160 in `vendor/`.

## Look

- Dark glass panels: `rgba(18, 22, 28, 0.72)` with a blur, 16–20 px corners, soft shadow.
- Accent yellow `#ffc83d`; Gloves orange `#ff7a1a`; money green `#4cd07d`.
- System font (`-apple-system, Segoe UI, Roboto`), bold titles, small grey notes.
- Round 46 px buttons for the top-right controls; big yellow primary buttons in menus.
- ACES tone mapping, sRGB output, soft shadows on "High", a gradient sky with a sun glow,
  fog that matches the horizon. Windows light up at night, street lamps glow and
  the five nearest lamps cast real light.

## World

- The town comes from OpenStreetMap (`data/radauti.osm`, ODbL). Run `python3 tools/osm_to_json.py`
  to rebuild `data/radauti.json` after changing the export. Always show
  "© OpenStreetMap contributors" in the game.
- Coordinates: metres, origin at the Orthodox Cathedral in Piața Unirii, x east, z south (north is up on maps).
- Buildings are extruded footprints with a facade texture (4 × 4 window bays) tinted per building;
  small houses get hip roofs with red tiles, larger buildings flat roofs.
- Hand-built landmarks: the cathedral (towers and green onion domes), every church's bell tower,
  Mânăstirea Bogdana, the statue of Bogdan I, the fountains, and the Hipodrom with the player's camp.
- Sounds are generated with the Web Audio API; there are no audio files.

## Systems

- **Player**: walks (Shift runs) or rides a **Kukirin** electric scooter (F), top speed 45 km/h.
- **Money** starts at $1000. **Hunger** empties in about 35 minutes; food from the real shops fills it.
- **Townsfolk** walk the real streets; press E to talk. Replies come from the AI proxy
  (`https://cbi-llama-proxy.junethecat07.workers.dev/`, POST `{ messages }` → `{ response }`).
  In the .exe the request goes through the desktop app; on a website the proxy has to send CORS headers.
- **Gloves** (phone app): food deliveries from the real restaurants to houses.
- **Missions**: seven starter missions, then free roam.
- **Fast travel**: phone map.
- **June and Capi** live at the camp, in the tent on the Hipodrom.
- **Saving**: on the device every 45 s, and with **My Day** (the same accounts as The Lemon Garden)
  every 2 minutes and on "Save now". Cloud saves go to `radautiSaves/{uid}`, never to the
  Lemon Garden save.
- **Intro**: Chaos Cat → "Made with Claude Code", with the languages and tools used (JavaScript, Three.js, HTML, CSS,
  Python, Electron; keep this line up to date) → `intro.mp4` if the file exists (skipped otherwise) → main menu.

## Desktop (.exe)

- `electron/main.js` serves the game from `app://game/` and does the AI requests.
- `.github/workflows/build-exe.yml` builds `Radauti-<version>.exe` (portable) on every push to `main`
  and attaches it to a release.
