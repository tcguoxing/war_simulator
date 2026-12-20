# WAR SIMULATOR

**English** | [简体中文](README.zh-CN.md)

[![CI](https://github.com/tcguoxing/war_simulator/actions/workflows/ci.yml/badge.svg)](https://github.com/tcguoxing/war_simulator/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![React](https://img.shields.io/badge/React-19-61dafb?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8-646cff?logo=vite&logoColor=white)](https://vite.dev)

> Repository: <https://github.com/tcguoxing/war_simulator>

**WAR SIMULATOR** is a text-command, turn-based strategy game for the browser. You are the Blue commander: issue Chinese orders to divisions, regiments, battalions and platoons, scout through fog of war, hold the line, and break the enemy — with 7,500 troops per side and no individual soldiers to click.

- **No per-turn deployment timer.** Turns never advance on their own. Press `Enter` (or “完成部署”) to finish the current turn; press `Enter` on an empty input to skip it.
- **Two ways to set match length.** Time limit (5 or 10 minutes) or round limit (8 or 12 rounds — both sides get 8/12 moves, i.e. you press `Enter` 8/12 times). See [Match length](#match-length).
- **Win** by destroying the enemy commander, reducing enemy strength to zero, or entering the enemy backyard when the optional backyard rule is on.

On the map, every Blue marker shows two things:

- **Number = global designation** (`6营` means 2nd Division, 3rd Battalion; `2师` means 2nd Division HQ).
- **Shapes = force composition**: square = battalion, diamond = platoon, circle = regiment HQ, hexagon = division HQ (the commander is already a big star and does not repeat a shape). For example, `■■■` = three battalions, `■■◆◆` = two battalions + two platoons, a single `●` = a regiment HQ.

Hover a unit cell (or tap on touch) for a tooltip with the full designation, status, strength and organisation; **click a unit row inside the tooltip** to select it and fill the command input. The map also has four **A–D strongpoints**: click a tag to fill a group order, send units to a strongpoint, or move everyone currently standing on it.

![Command screen](screenshots/final/game-start.png)

---

## Quick start

Requirements: **Node.js 22+** and **pnpm 11+** (e.g. `corepack enable` or `npm i -g pnpm`).

```bash
git clone https://github.com/tcguoxing/war_simulator.git
cd war_simulator
pnpm install
pnpm dev              # http://127.0.0.1:5173
```

Production build and preview:

```bash
pnpm build
pnpm preview          # http://127.0.0.1:4173
```

On the landing page choose the match length (5/10 minutes or 8/12 rounds), backyard rule and enemy difficulty (Recruit / Veteran / Ace), then enter the command post. The command input is focused automatically: type designations and actions (multiple orders separated by `；`), and press `Enter` to end the turn. The whole game can be played from the keyboard.

> Windows PowerShell may block `pnpm.ps1`; use `pnpm.cmd` instead, or run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`.
>
> E2E tests prefer a locally installed Chrome and otherwise fall back to Playwright's bundled Chromium. Run `pnpm exec playwright install chromium` once if no local Chrome is found.

---

## Highlights

- **Text-first command** — a deterministic Chinese command parser, not a general-purpose LLM. Write `3师2营进攻F4区` or `C集团全部转移到B阵地`; the optional `令` prefix is accepted for compatibility but no longer required or shown anywhere in the UI.
- **Manual turns, no deployment countdown** — read the map, search units, inspect tooltips and write a batch of orders for as long as you like. The turn ends only when you press `Enter`.
- **Duration or rounds** — choose a 5/10-minute real-time limit or an 8/12-round match where both sides get 8/12 moves, with no match clock. The top bar shows “剩余回合 `06 / 08`” in round mode.
- **Visible force composition** — shape pips under every Blue marker show what is inside each cell; hovering still gives the full list. Enemy/ghost markers never show pips or designations.
- **Fog of war** — only your own units reveal the map. Platoons are your eyes (2 cells; 3 while reconning). Enemies appear only while in visual contact; losing contact leaves a decaying “last known position”.
- **A–D strongpoints and groups** — `A阵地` (E2), `B阵地` (F2), `C阵地` (E5), `D阵地` (F5). Units currently standing on a strongpoint form a named group (`C集团`), so `C集团全部转移到B阵地` moves everyone on it at once.
- **Fuzzy autocomplete** — type `3` to list related units, formations and groups; type `3师2营` to jump to the unit; type `C集团` for the group. Digit-only (`32` → `3师2营`) and Chinese numerals (`三师二营`) work too. Use `↑/↓`, `Enter`/`Tab` or click.
- **Hover, click, inspect** — tooltips are interactive; click a unit row (or a Blue cell on the map) to select and fill the designation. Touch taps pin the tooltip.
- **Formation-level orders** — whole divisions, regiments, battalions, type groups (`1师各排`), `所有营`, `全军`, and strongpoint groups.
- **Backyard rule (optional)** — any enemy unit entering your backyard (A6–B7) loses the game immediately; stepping into the enemy backyard (J1–K2) wins.
- **Three AI difficulties** — Recruit, Veteran, Ace. The AI only reads its own observations and public base/backyard coordinates; it never peeks at hidden Blue units.
- **Keyboard-first, responsive, no external assets** — full keyboard flow, 390–1920 px layouts, code-generated icons/shapes and Web Audio sound effects.

---

## Match length

Choose one of four options on the landing page:

| Option | How it ends |
|---|---|
| **5 minutes** | Real-time match clock; when it reaches zero, compare remaining strength → alive units → draw. |
| **10 minutes** (default) | Same as above, more time. |
| **8 rounds** | Both sides get 8 moves (you press `Enter` 8 times). No match clock. After the 8th turn is resolved, compare remaining strength → alive units → draw. |
| **12 rounds** | Same as above, 12 moves each. |

- In **round mode** the top bar shows **剩余回合 `08 / 08`** (rounds left), `ROUNDS LEFT`, and **回合 `01 / 08`**; the mission clock advances by round progress. Waiting for 10+ minutes will not end the match.
- Commander death, zero strength and backyard entry still end the match immediately if they happen during a round.
- The game clock, report “用时” and pause behaviour remain sensible in both modes. In round mode, pause freezes elapsed time but does not change the round count.
- The duration and round limits are **mutually exclusive** in the UI. (See [Design notes](#design-notes--limitations).)

---

## How to play

### A turn

- One turn is one **node**. During deployment the world is frozen: no movement, combat or AI action.
- **There is no per-turn countdown and the turn never advances automatically.** Write all orders for the turn, then press `Enter` (or “完成部署”). The UI submits the batch and advances one node; movement, backyard check, combat, recovery, fog, warnings, victory checks and AI planning are resolved together.
- Press `Enter` with an empty input to skip the turn without orders.
- Separate multiple orders with `；`, `;`, `。` or a newline. All orders in the batch share the same turn and resolve atomically.
- **One bad clause rejects the whole batch** — nothing is executed and the text stays in the input.
- `Ctrl+P` pauses the match and the clock; pressing `Enter` while paused does not advance. Press `Ctrl+P` again to resume.

### Command syntax

```text
[令] <unit / group> <action> [to/toward] <cell / strongpoint> [within N nodes] ； <next order>
```

- **`令` is optional** and no longer shown in the UI or docs. `2师3营进攻F4区` and `令2师3营进攻F4区` are equivalent.
- Targets can appear before or after the action: `向A5区进攻`, `进攻至A5区` and `进攻A5区` are equivalent.
- Coordinates: `A5`, `a5`, `A-5`, `A5区`, `坐标A5`. Strongpoints: `A阵地` / `A点` … `D阵地` / `D点` (note: `A阵地` is E2, not column A).
- Actions: `进攻` (attack), `行进/前往/去/转移/开往/…` (move), `防守` (defend), `待命` (hold), `侦察` (recon), `撤退` (retreat), `突围` (breakout), `收拢` (rally), `支援` (support). See the in-game manual (`F1`) for the full keyword list.
- Forced march: `急行`, `强行军`, or `在1节点内` / `1节点内到达` — +1 speed, but ×0.65 combat power for the next two turns.
- No unit selector (e.g. `向A5区进攻`) is an error; write `全军向A5区进攻` if you mean everyone.
- Chinese numerals 1–10 are accepted (`二师三营` → `2师3营`).

### Selecting units

| Syntax | Selects | Notes |
|---|---|---|
| `2师3营` / `2师3营部` | 6营 (battalion) | Also `6营` |
| `2师3营1排` / `2师3营排` / `2师3排` | 6排 (platoon) | Also `6排` |
| `2师3团部` / `2师3团` | 6团部 (regiment HQ) | Also `6团` |
| `2师` / `2师部` | 2师部 (division HQ) | |
| `2师各部` | All 10 units of 2nd Division | Division HQ, 3 regiment HQs, 3 battalions, 3 platoons |
| `2师3团各部` | Regiment HQ + battalion + platoon | Whole regiment |
| `2师3营各部` | Battalion + its platoon | |
| `1师各排` / `1师各营` / `1师各团部` | All platoons / battalions / regiment HQs in a division | Type groups |
| `所有排` / `所有营` / `全军` | All 9 platoons / 9 battalions / everyone except the commander | |
| `C集团` / `C集团全部` / `C阵地全部` | Every Blue unit currently on C阵地 (E5) | A / B / D work the same way; empty strongpoint = error |
| `司令官` / `指挥官` | The commander | |

Multiple selectors can be joined with `、`, `,`, `和`, `及` or `与`, e.g. `1营、2营进攻F4区`.

### Strongpoints and groups

| Strongpoint | Cell | Initial Blue garrison |
|---|---|---|
| `A阵地` | E2 | 8营 (3师2营) |
| `B阵地` | F2 | empty |
| `C阵地` | E5 | 9营 (3师3营) |
| `D阵地` | F5 | empty |

- A **group** is positional: `C集团` means “all Blue units currently standing on C阵地”. Units that move away leave the group. The group is computed live, not stored as a fixed formation.
- Click a strongpoint tag on the map to put `C集团 ` into the input (only when the input is empty). Hovering the strongpoint cell shows the group hint in the tooltip.
- Order the group to move: `C集团全部转移到B阵地`. Order it to hold: `A集团防守`.
- Move a specific unit there: `3师2营前往A阵地` (or `去A阵地`). Coordinates still work: `1师1营前往A5区`.
- `A阵地` alone is a target (“go to E2”); use `A集团` or `A阵地全部` to command everyone on it.

### Search and autocomplete

- Triggered while the current clause has no action word. Once you type an action (e.g. `进攻`), the dropdown closes so it does not cover the preview.
- Candidates: living Blue units, commandable formations (`3师各部`, `3师各排`, `3师各营`, `3师2团各部`, `3师2营各部`, `所有排`, `所有营`, `全军`), and occupied strongpoint groups (`A集团`–`D集团`). Empty strongpoints and all enemy units are excluded.
- Matching: substrings, short designations, digit strings (`32` → `3师2营` / `3师2团部`) and Chinese numerals (`三师二营`).
- Keyboard: `↑/↓` select, `Enter`/`Tab` fill, `Esc` clears. You can also ignore the dropdown and keep typing. Click/tap a row to fill it.

### Map and interface

- **Top bar** — time left (time mode) or rounds left `06 / 08` (round mode), battle clock/phase, current turn, `手动回合 / Enter 结束本回合`, pause, sound, manual, redeploy. Time mode turns red in the last 60 seconds; round mode highlights when ≤2 rounds remain.
- **Tactical map** — A–K / 1–7. Lit cells = observed, dark teal = fog. Blue = your units, red = detected enemies, amber dashed = last known position. Blue markers show designations and shape pips; A–D strongpoints have amber dashed frames and tags. Bursts = last turn's combat; arrows = current orders; `×N` = stacked cells; selected units pulse.
- **Situation** — remaining strength, confirmed kills, commander/backyard/contact/routed status, Blue unit counts by type, detected enemies, losses.
- **Order of battle** — collapsible division groups listing every living unit, status, strength and organisation; click/`Enter` to select and fill the input.
- **Field intelligence** — per-turn contact, arrival, combat and warning entries; auto-scrolls.
- **Command terminal** — order history, live preview/errors, autocomplete, input, example chips. Empty input shows “结束回合”; with text it shows “完成部署”. `Enter` advances, `↑/↓` navigates suggestions/history.
- **After-action report** — result, reason, duration, both sides' remaining/lost strength, destroyed units, evaluation; rematch, adjust settings, or inspect the map.
- **Touch** — tap a cell to pin the tooltip at the bottom of the board; tap `×` to close. Tap strongpoint tags to fill group orders.

### Keyboard shortcuts

| Key | Action |
|---|---|
| `Enter` | Start from the landing page; accept a highlighted suggestion; otherwise **end the turn and advance** (empty input = skip); confirm dialogs |
| `/` | Focus the command input from anywhere (never inserts `/`) |
| `↑` / `↓` | Navigate suggestions when open; otherwise browse command history |
| `Tab` | Move between settings, buttons, examples, strongpoint tags and units; accept a highlighted suggestion; focus trap in dialogs |
| `P` | Pause / resume when focus is outside the command input |
| `Ctrl+P` | Pause / resume anywhere, including inside the input |
| `M` | Sound on/off outside the input |
| `Ctrl+M` | Sound on/off anywhere |
| `F1` | Open/close the field manual (pauses while open) |
| `Esc` | Close dialogs; clear the input if it has text; otherwise pause/resume |

> Inside the command input, `p` and `m` are reserved for Chinese IME input. Use `Ctrl+P` / `Ctrl+M` there.

---

## Rules

### Victory

| Condition | Result |
|---|---|
| Commander destroyed | That side loses immediately. Blue commander starts at B6. |
| Strength reaches zero | That side loses immediately. Each side starts with 7,500. |
| Backyard (optional) | If enabled, any enemy unit (including routed units) entering your backyard loses the game immediately; entering the enemy backyard wins. Both backyards start with four garrisoned cells; attackers must clear a cell first. Blue backyard A6–B7; Red J1–K2. |
| Limit reached | Time mode: at 5/10 minutes. Round mode: after both sides have taken 8/12 turns. Compare remaining strength → living units → draw. |

When the backyard rule is off, those cells are just the HQ area and trigger nothing.

### Force composition

Each side: 1 commander (120), 3 division HQs (300 each), 9 regiment HQs (200 each), 9 battalions (400 each) and 9 platoons (120 each) — **31 units / 7,500 strength**.

- 1st Division: 1st/2nd/3rd Regiments, each with one battalion and one platoon.
- 2nd Division: 4th/5th/6th Regiments.
- 3rd Division: 7th/8th/9th Regiments.

Shape pips under a Blue marker show every non-commander unit in that cell (up to 6, then `+N`); the commander is the large star. The number on the marker is the global designation of the primary unit. Enemy and ghost markers show no pips and no designations.

### Fog and recon

- Only your living units reveal cells. Base detection radius is 1 cell; platoons have 2; recon posture adds +1 (so 3 for platoons, 2 for others). Chebyshev distance (orthogonal or diagonal).
- Enemies are visible only while in visual contact. Losing contact leaves an amber dashed ghost for about 2 turns; it is stale information.
- Casualty statistics only count currently detected enemies; confirmed kills come from combat results.

### Combat and morale

- Attack: outgoing ×1.15, incoming ×0.95. Defend: incoming ×0.78, outgoing ×1.0. Hold: incoming ×0.86, outgoing ×0.90 and faster organisation recovery.
- Move/recon reduce firepower; recon gives +1 detection.
- Rout: organisation ≤0 or strength ≤20% of maximum. Routed units fall back toward their base and refuse normal orders until rallied. Rally restores organisation quickly; a routed unit returns to normal at org ≥25 / can finish rallying at ≥70.
- Command chain: a regiment HQ looks to its division HQ; battalions look to their regiment HQ; platoons look to their battalion. Living superior = +10% attack; lost superior = −15% attack, +15% incoming damage and “失联” (out of contact). Division HQs and the commander have no superior.
- Forced march: +1 speed; fatigue 2 turns; ×0.65 combat power while fatigued.

### Enemy AI

- Three difficulties only change scouting density, reaction cadence, coordination size, reserves and flanking ambition; unit statistics are identical.
- AI reads only `state.observation.red` plus public base/backyard coordinates. It never reads hidden Blue units.
- Opening: recon → assemble on the G line → coordinated attack after contact. It does not rush B6 or flank on turn 1. Each round the AI acts once, after the player's orders resolve.
- Progress fallback in turn mode: if the player takes a very long time / plays few turns, the AI switches to attack earlier — Recruit 40% / Veteran 30% / Ace 20%; flanking: Recruit off / Veteran 35% / Ace 25%. In time mode progress is elapsed time / match duration; in round mode it is completed rounds / total rounds. Whichever threshold (node or progress) is reached first applies; `auto` mode is unaffected.

---

## Screenshots

| | |
|---|---|
| ![Force composition and tooltip](screenshots/final/game-tooltip.png) **Shape pips + clickable tooltip** | ![Strongpoint group order](screenshots/final/game-post-order.png) **A–D strongpoint group order** |
| ![Fuzzy search](screenshots/final/game-search.png) **Fuzzy autocomplete** | ![8-round mode](screenshots/final/game-rounds.png) **8-round mode: rounds left in the top bar** |
| ![Round report](screenshots/final/report-rounds.png) **Round-limit after-action report** | ![Help](screenshots/final/help-commands.png) **In-game field manual (Chinese)** |

More screenshots (landing, mobile, 1366/1920, enemy tooltip, combat, reports, production build) are in [`screenshots/final/`](screenshots/final/).

> The game UI and in-game manual are written in Chinese, because orders themselves are Chinese text commands. The repository README is available in English (this file) and Chinese ([README.zh-CN.md](README.zh-CN.md)).

---

## Project structure

```text
war_simulator/
├─ src/
│  ├─ game/            Pure TypeScript engine (no React / DOM)
│  │  ├─ types.ts      State, config, orders, strongpoints
│  │  ├─ scenario.ts   Map, OOB, A–D strongpoints, deployment, clock, PRNG
│  │  ├─ parser.ts     Chinese command grammar, selectors, strongpoint groups
│  │  ├─ orders.ts     Preview/apply, auto targets, summaries, warnings
│  │  ├─ movement.ts   Movement, forced march, arrival
│  │  ├─ combat.ts     Combat, organisation, rout/rally, command chain
│  │  ├─ fog.ts        Detection, contact, ghosts
│  │  ├─ ai.ts         Red AI (three difficulties, turn progress fallback)
│  │  ├─ engine.ts     Game loop, victory/limit checks, config, DEV hook
│  │  ├─ index.ts      Public engine API
│  │  └─ CONTRACT.md   Full rules and engine contract (Chinese)
│  ├─ lib/             Formatting, fuzzy suggestions, Web Audio
│  ├─ hooks/           useGame (match state, manual turns, pause), useSound
│  ├─ components/      Landing, GameScreen, BattleMap, CommandConsole, Roster, TopBar, HelpModal, AfterAction…
│  ├─ styles/          Design system + responsive styles
│  └─ App.tsx          Landing ↔ command post ↔ report
├─ tests/
│  ├─ game/            Vitest: 155 tests in 10 files
│  └─ e2e/             Playwright: 13 browser tests
├─ scripts/
│  └─ screenshots.mjs  Regenerate screenshots/final
├─ screenshots/final/  24 screenshots used in the docs
├─ docs/               Test, QA and review records (Chinese)
├─ public/             Favicon
├─ .github/workflows/  CI: typecheck + unit tests + build
├─ README.md           English README (default)
├─ README.zh-CN.md     Chinese README
└─ LICENSE             MIT
```

### Engine API (summary)

- `createGame(config)`, `previewCommand(state, text, side)`, `submitCommand(state, text, side)`, `advanceNode(state, elapsedMs?)`, `endByTime(state)`, `getClock(state)`.
- `GameConfig.timing`: `'auto' | 'turn'` (default `'auto'`; the UI uses `'turn'`). `GameConfig.turnLimitMs`: `0` = manual end (UI), positive = legacy deployment window cap (≤120,000), default 120,000. `GameConfig.roundLimit`: `0` = time mode (default); `8/12` = both sides get N turns, ending with `outcome.reason = 'rounds'` after the Nth turn. Positive values are clamped to 99.
- `state.elapsedMs`: real elapsed time (turn mode: accumulated from `advanceNode(elapsedMs)`, excluding pause; auto: node count × 4s). `endByTime` fills it to the match duration.
- Clock: round mode uses `node / roundLimit`; time mode uses elapsed real time; auto uses node progress. `getClock(state)` selects automatically.
- State is mutated in place, deterministic PRNG in `state.rngState`; tests use explicit seeds. The UI generates a random seed per battle.
- DEV-only hook `window.__warSim`: `advance(count, elapsedMs)`, `endByTime()`, `pause()`, `resume()`, `state()`. It is absent from production builds.
- The parser/engine have no DOM dependency; `src/lib/suggestions.ts` is pure and unit-tested.

---

## Testing and CI

```bash
pnpm test             # Vitest engine tests: 155 tests / 10 files
pnpm e2e              # Playwright browser E2E: 13 tests
pnpm typecheck        # tsc --noEmit
pnpm build            # tsc --noEmit && vite build
pnpm screenshots      # regenerate screenshots/final (dev :5173 + preview :4173 running)
```

- **Engine tests (155 / 10 files)** cover deployment and strength, command parsing (all actions, errors, strongpoints, group selectors, no-`令` syntax), preview/atomic rejection, movement/forced march, combat/organisation/rout/rally, command chain, fog/contact/ghosts, backyard/commander/strength/time/round outcomes, AI fairness and full games, manual turn mode with `endByTime`, round-limit mode, A–D strongpoints and groups, fuzzy suggestions, and smoke runs. See [docs/TEST-REPORT.md](docs/TEST-REPORT.md) (Chinese).
- **Browser E2E (13)** cover landing/settings/F1 manual, no-`令` batch deployment and atomic rejection, history, keyboard pause and empty-Enter skip, manual turns not auto-advancing, map shape pips/A–D strongpoints/tooltip clicking, fuzzy search and keyboard fill, group orders and strongpoint tags, fog and enemy non-leakage, roster/manual examples, after-action report, victory/leave confirmation, **8-round mode (no time-out after 11+ minutes, ending after 8 Enters, switching to 12 rounds)**, fake-clock verification of the timed mode and touch-pinned tooltip. See [docs/QA-REPORT.md](docs/QA-REPORT.md) (Chinese).
- **CI** runs type-check, unit tests and production build on every push/PR via [`.github/workflows/ci.yml`](.github/workflows/ci.yml). E2E is run locally (browser setup described above).
- **Screenshots** (`pnpm screenshots`) require both `pnpm dev` and `pnpm build && pnpm preview` running. It uses local Chrome when available, or Playwright's Chromium.

---

## Design notes & limitations

- **Match length is either time or rounds** — not “time AND rounds”, and not unlimited. The top bar, report, AI progress fallback and engine limit checks all follow the selected mode. A future “both limits” or “no limit” mode would need a new ending rule.
- **Round mode**: the engine resolves the Nth turn (movement, combat, backyard, commander, strength) before comparing remaining strength. Immediate win/loss conditions take precedence. 12-round matches use the same `roundLimit` logic and are covered by config/top-bar assertions; the full E2E playthrough uses 8 rounds.
- **A–D strongpoints** are a design choice at E2/F2/E5/F5 (avoiding the backyards and the commander, with one starting battalion on A and C). Change `POSTS` in `src/game/scenario.ts` to relocate them (and update tests/manual).
- **Groups are positional** — units leaving the strongpoint leave the group. `C阵地` alone is a target (“go to E5”); use `C集团` or `C阵地全部` to command the occupants.
- **Positions can stack** — friendly units may share a cell; the map shows `×N` and the tooltip lists every unit. A strongpoint group includes all Blue units on that cell.
- **Map pips** — shape pips show non-commander units; the commander is the star. On short screens (1366×768) markers shrink to 30 px and pips to 8 px with extra gap so D2/D5 diamonds are not covered by the next row. See `map.css` media queries (`max-width: 1420px`, `min-width: 1600px`).
- **Search scope** — only the current clause's unit/group fragment; action words close the dropdown; no free-form NLU; target coordinates are not suggested; enemy units and empty strongpoints never appear.
- **Keyboard & tooltips** — tooltips are mouse/touch-oriented; keyboard users rely on map designations/pips, the order of battle, intel log, strongpoint tags and direct input.
- **No undo** — invalid batches are rejected atomically; issued orders are replaced by new orders.
- **Not implemented** — save/load, multiplayer, custom map editor, external art/audio assets. Everything visual/audio is generated in code.
- **AI** is heuristic, not a search-based planner; unusual player strategies may fall outside its tuning.
- **E2E** is tested on Chrome/Chromium at 1440×900, 1366×768, 1920×1080 and 390×844 touch; real iOS/Android devices and automated IME composition are not covered.

---

## Documentation

- [README.zh-CN.md](README.zh-CN.md) — full Chinese README.
- [src/game/CONTRACT.md](src/game/CONTRACT.md) — rules, command grammar, strongpoints/groups, AI constraints and engine contract (Chinese; source of truth for engine behavior).
- [docs/TEST-REPORT.md](docs/TEST-REPORT.md) — engine tests (155 / 10 files), balance and tuning notes.
- [docs/QA-REPORT.md](docs/QA-REPORT.md) — E2E (13), keyboard, responsive and visual QA records.
- [docs/REVIEW.md](docs/REVIEW.md) — acceptance review and design decisions.
- [screenshots/final/](screenshots/final/) — final screenshots.

> `docs/` and `CONTRACT.md` are development records written in Chinese. The READMEs provide the English overview.

---

## License

[MIT](LICENSE) © 2026 sun guoxing.

All game code, UI and documentation are original implementations. No external image or audio assets are bundled; map graphics, icons and sound effects are generated in code.

Issues and pull requests are welcome: <https://github.com/tcguoxing/war_simulator/issues>.
