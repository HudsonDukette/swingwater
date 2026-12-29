# Swingwater

A small rope-and-hook lantern swing game for the browser. A lantern hangs from a fixed pivot on a rope. You swing it back and forth by holding (pushing) on the correct side, shorten or lengthen the rope, and let go at the right moment to fling the lantern onto a floating dock. Three lanterns per level. Land on the first try for three stars.

- 25 handcrafted levels, then an Endless mode (shuffled drifts, one run score)
- Sea at night: deep navy, cyan and pale blue line art, with warm amber light only on the lantern and its trail
- All art is drawn in code on a canvas. No image files, no web fonts, no external libraries, no network calls.
- All sound is synthesized with WebAudio: a soft thump on push, a whoosh on release, a chime on landing, a low tone on a miss. Mute with the button or `M`; the choice is saved.
- Progress (stars per level, best push count, unlocked levels, endless best) is saved in `localStorage`
- Plays on desktop, phone landscape and phone portrait

## Play

Open `index.html` in a modern browser. It runs offline straight from the folder; no server or build step is needed.

### Controls

| Action | Mouse / touch | Keyboard |
| --- | --- | --- |
| Push the swing (hold to keep pushing) | Press and hold on the side to push toward. Release to let go of the rope. | `Space` (hold to keep pushing), release to let go |
| Shorten the rope | On-screen **Shorten** button (touch) | `↑` |
| Lengthen the rope | On-screen **Lengthen** button (touch) | `↓` |
| Restart level | Restart button in the HUD | `R` |
| Mute / unmute | Sound button (start screen, HUD, pause panel) | `M` |
| Pause / resume | Pause button in the HUD | `P` or `Esc` |

The game pauses itself when the tab loses focus.

### How it plays

- Push on the side the lantern is already moving toward. That adds full energy. A tap on the wrong side only adds a weak push.
- Shortening the rope while swinging speeds the lantern up (the angular momentum is kept). Lengthening it slows the swing and gives a lower, deeper release point.
- Let go and the lantern flies as a projectile. Gravity, gusts and your release angle decide where it lands.
- Rocks (spires), drifting logs and gust boxes are hazards. Hitting a rock or log, or falling into the sea, uses one lantern.
- Later levels add a second pivot rope in a row: fly into the hanging rope's catch circle and the second rope catches the lantern. Some docks drift left and right, so read their rhythm.
- **Stars:** 3 for a first-try clear, 2 when two lanterns are used, 1 when all three are used.
- **Par and best:** the HUD and the levels grid show the pushes used, the level par, and your best push count for a clear.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure: canvas, HUD, start screen, levels grid, overlays |
| `style.css` | UI styling (navy, cyan, pale blue) |
| `game.js` | Core: physics engine, solver, WebAudio sound, save data (also loads in Node) |
| `game-ui.js` | Game state, input, screen flow, HUD, overlays and the levels grid |
| `game-render.js` | Canvas art: sea, sky, pivots, rocks, logs, gusts, docks, lantern, effects |
| `levels.js` | The 25 handcrafted levels |
| `README.md` | This file |
| `PAGE.md` | itch.io page copy (description, genre, tags, price line) |
| `cover.png` | 630×500 itch cover, drawn in code |
| `screenshots/` | Five 1280×720 screenshots plus two phone shots in `screenshots/mobile/` |
| `test/swingwater.test.cjs` | Headless Playwright test (see below) |
| `tools/` | Dev helpers: `bundle.py` (builds the itch zip), `tune.cjs` (solver report), `screenshots.cjs`, `cover.cjs` + `cover.html` |
| `swingwater-itch.zip` | itch upload: exactly `index.html`, `style.css`, `game.js`, `levels.js` at the zip root |

`cover.png`, `screenshots/` and `swingwater-itch.zip` are binary build outputs kept in the delivery folder next to the repo files. Rebuild them with `node tools/cover.cjs` and `node tools/screenshots.cjs`; rebuild the zip with `npm run bundle`.

## The itch upload zip

`swingwater-itch.zip` contains only the four game files at the zip root (`index.html`, `style.css`, `game.js`, `levels.js`). The repo keeps the browser script in three readable files (`game.js`, `game-ui.js`, `game-render.js`); `npm run bundle` (`python3 tools/bundle.py`) joins them into one `game.js` and writes an `index.html` with a single script tag, so the zip is self-contained. The full test suite passes against both the repo layout and the unzipped build. On itch.io, create an HTML project and upload this zip; set the embed size to 1280 × 720, enable the fullscreen button and mobile support (orientation: any).

## Tests

The test uses Playwright with its bundled Chromium. Do this once:

```bash
npm install
npx playwright install chromium
```

Then run:

```bash
npm test
```

`test/swingwater.test.cjs` serves the game files from a tiny local HTTP server (no internet) and checks:

- the page loads with zero console errors and zero uncaught page errors
- start screen, mute persistence in `localStorage`, Play, the levels grid, the pause on losing focus
- level 1 with real mouse and keyboard events: push, hold auto-push, wrong-side weak push, release, flight, rope length arrows, `R` restart, a water miss using one lantern
- a solver plan for level 1 replayed with real mouse and keyboard input lands the lantern on the dock, opens the result panel with 3 stars, and saves stars, best pushes and progress to `localStorage`
- stars, best pushes and unlocked levels survive a reload; the levels grid shows 25 cards with the right lock state
- all 25 levels load in the browser without errors
- the solver proves every one of the 25 levels can be cleared within its push par (and that all five two-pivot levels really use the second rope); the same plans are replayed with the page's engine copy
- endless mode unlocks after level 25, starts, can be cleared and saves its best score
- phone landscape (844×390) and portrait (390×844) layouts work, including the on-screen rope buttons
- the game files contain no external links, image files or web fonts

The solver (`Swingwater.solve` in `game.js`, core) is a beam search over 50 ms ticks. At each tick it can wait, hold left, hold right, let go of the rope, shorten or lengthen the rope. It runs on the same physics engine as the game, so a plan that the solver finds is a real clear. `node tools/tune.cjs` prints the per-level solver report.

### Last run in this workspace

```
checks passed : 129
checks failed : 0
console errors: 0
levels proven clearable (Node solver, within par): 25 / 25
levels cleared in the browser (solver replay): 25 / 25
```

The same test run against the unzipped `swingwater-itch.zip` also passed 129 / 129 checks with 0 console errors.

## Made with AI assistance

Swingwater was designed, coded, drawn, tested and packaged by Hudson Dukette together with an AI coding assistant (Freebuff). The AI wrote the code, the tests and the level par values (checked by the solver); Hudson set the brief and approved the result.
