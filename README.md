# Session Pet 🐱🐹🐰

Tiny pixel pets that live on your desktop, **one pet per LLM session**.
A pet runs in place while its session is working and sits still while it rests.
When Session Pet detects that a session needs your input, its pet keeps moving with 💗 heart eyes until the request is resolved.
A small emoji over a busy pet shows the kind of work (🤔 thinking, ✏️ editing, 🌐 web …).
Click a pet to see what that session is doing.

User guide (Korean): [docs/USER_GUIDE.md](docs/USER_GUIDE.md)

Each LLM gets its own animal. Pick it on the **Home** screen, and change it any time. Two LLMs that are on never share an animal. An LLM that is switched off, or not found on this computer, holds no animal, so the others can pick its one. Switch it back on and it keeps its old animal if that is still free, or moves to a free one.

## Pets

9 animals and 48 skins. Each strip shows the resting pose and the 4 working frames of the first skin.

| Animal | Looks like | Skins | While working |
|---|---|---|---|
| 🐱 Cat | <img src="assets/skins/cat-apricot@4x.png" width="260" alt="cat"> | apricot, gray, black, tuxedo, tabby, pink | runs in place with fierce eyes |
| 🐹 Hamster | <img src="assets/skins/hamster-golden@4x.png" width="260" alt="hamster"> | golden, gray, choco, cream, panda, sapphire | nibbles a sunflower seed |
| 🐥 Chick | <img src="assets/skins/chick-yellow@4x.png" width="260" alt="chick"> | yellow, eggshell, fluffy, quail, rooster comb | flaps its wings and hops |
| 🐶 Dog | <img src="assets/skins/dog-shiba@4x.png" width="260" alt="dog"> | shiba, husky, dalmatian, patched, bichon, poodle | pants, wags and stomps |
| 🐵 Monkey | <img src="assets/skins/monkey-brown@4x.png" width="260" alt="monkey"> | brown, choco, golden, gray, snow monkey, pink | jumps with both arms up |
| 🐰 Rabbit | <img src="assets/skins/rabbit-white@4x.png" width="260" alt="rabbit"> | white, cream, strawberry patch, spotted, dutch, choco | crouches, then leaps |
| 🦘 Quokka | <img src="assets/skins/quokka-classic@4x.png" width="260" alt="quokka"> | classic, sand, cocoa, flower | sways and claps with a big smile |
| 🦫 Capybara | <img src="assets/skins/capybara-plain@4x.png" width="260" alt="capybara"> | plain, yuzu, hot-spring towel, bird friend, dark brown | nods slowly and chews |
| 🐿️ Squirrel | <img src="assets/skins/squirrel-chipmunk@4x.png" width="260" alt="squirrel"> | chipmunk, red, gray, flying | looks around, hops and flicks its tail |

Every pet closes its eyes while resting and switches to 💗 heart eyes while waiting for you.

Skins are given in table order, not at random. A new session gets the least-worn skin, so once every skin is in use the round starts again from the first one. A session keeps its skin until it ends, unless you pick another animal for its LLM.

Defaults:

| LLM | Default pet |
|---|---|
| Claude Code | 🐱 cat |
| Codex | 🐹 hamster |
| OpenBot | 🐰 rabbit |
| Grok Build (terminal) | 🐿️ squirrel |
| Gemini (Antigravity) | 🐶 dog |
| Cursor / Grok Build (desktop) | 🐵 monkey |

> **Beta.** Windows only for now.

## Install

1. Download `SessionPet-Setup-<version>.exe` from **Releases**.
2. Run it. Windows SmartScreen may warn because the beta is not code-signed: choose **More info → Run anyway**.
3. The **Home** window opens. Turn on the LLMs you use and pick an animal for each.

The Home window also has a short **사용법** list (drag, Shift + drag, F8, closing the bubble, right-click menu).

Open Home again any time by clicking the cat icon in the taskbar tray.

### Connect Grok Build, Antigravity or Cursor on Windows

These integrations use Windows PowerShell. On macOS and Linux, Home hides the hook cards and settings, and Session Pet does not change the tools' settings.

Turn on the relevant card in **Home**, then send a new request in the tool. Restart the tool if its hooks have not reloaded. Cursor and its successor, Grok Build desktop, share one card. The Grok Build terminal has a separate card. The Gemini card covers Google Antigravity App and IDE, which share hook settings with Antigravity CLI. Consumer Grok and Gemini chat are outside these integrations.

These cards show one pet per main conversation and the request, workspace, model and latest tool name when the source supplies them. Grok Build terminal shows heart eyes on a reported permission prompt. Cursor / Grok Build desktop and Antigravity show working and resting states. These hooks do not collect token counts, to-do progress or full replies.

## What the bubble shows

- **Header**: the session title, a status chip with the state word in capitals (🤔 THINKING 12 min, ✍️ WRITING, WORKING, 💗 WAITING 3 min, 💤 ENDED 41 min ago) and the tool name
Below the header, each row has its label in a left column:

- **NOW / WAIT / LAST**: the one thing to read first, in bold soft brown like the title (a step darker than TASK)
  - NOW (working): the current step with its emoji (🤔 thinking, 🔌 MCP, 🧠 memory, 🖥️ server, 🌐 web, ✏️ edit …), led by a small uppercase kind tag, like `🤔 THINKING - Reviewing results`. Full paths are shortened to the file name. The two steps before it sit below in small grey text.
  - WAIT (💗 pink): the session's last message and what it waits for. Claude Code reports questions and approvals. Codex and OpenBot support explicit questions recorded locally. Grok Build terminal reports permission prompts.
  - LAST (💤 resting): the session's last message
- **TODO**: a bar and `3/5` (done/total), when the LLM keeps a to-do list
- **TASK**: what you asked the session, up to three lines in grey, under a thin line
- **Bottom line**: model, git branch, new tokens used in the last request and the folder name only. New tokens leave out cache reads (the same conversation read again at every step).  No dollar cost is shown for any LLM. Hover the tokens for the input/output/cache split, or the folder for its full path.

Each pet represents a main session. Task, progress, token usage and the last reply come from that session. Subagents and delegated work do not get their own pets. An OpenBot shared channel has one pet, which also tracks active delegated work when the directly assigned agents stop.

Sessions waiting for you come first, then working ones, then resting ones.
A session that rests for 20 minutes moves to the basket. By default the app hides any session after 3 hours without recorded activity; you can change this to 1 hour in the settings tab.
A waiting session stays on the desktop until it resumes or expires.

Close it with ×, Esc, or by clicking the pet again. Clicking anywhere else (another app, the desktop, another pet) closes it too, so only one bubble stays open; turn **Close bubble when clicking elsewhere** off in the Settings tab to keep several open. Drag pets anywhere; they remember their spot.

## Moving pets

- **Drag**: drag one pet anywhere. It remembers its spot.
- **Shift + drag**: hold Shift while dragging a pet and every pet and the basket on the same monitor move together, keeping their spacing. Drag onto the next monitor and the whole group follows it; the group stops together at that monitor's edge. The group only moves to a monitor it fits on as a whole; if it is spread too wide for a smaller monitor it stays on the last monitor it fit on. In arrange mode the whole arrangement and the basket move together too; on the drop it stands again in the current shape on the monitor it was dropped on (back in place on the same monitor).
- **F8**: click a pet or the basket once, then press F8. All pets and the basket move to the next monitor (left to right, then back to the first). F8 is read only while a pet window has the keyboard focus, so it is ignored while you use another app. In arrange mode the row stands along the bottom of the new monitor.
- The monitor you moved to (by F8, or by dropping a Shift group on a different monitor than it started on) is remembered as the home monitor. Arrange mode, new pets and the basket use it. Moving a group around inside the same monitor does not change it. If it is not connected, the primary monitor is used until it returns.

## Settings tab

Use **Home | Settings** at the top of the Home window. You can set bubble background opacity (0-100%, default 88%; at 0% the background, shadow and tail disappear; text and buttons stay, and may be hard to read on some backgrounds), text size (small, normal, large), bubble text color (auto, dark, light; default auto; it only applies at 40% opacity or lower, and auto follows the Windows dark mode), always on top, how long a session stays on screen (1 or 3 hours, default 3), whether a click elsewhere closes the open bubble (on by default), and pet size (75-200% in 25% steps, default 100%; it scales pets, status emoji and the basket, not the bubble), and an arrange mode that lines pets up along the bottom of the home monitor, with a shape choice: one row (default), several rows (up to 3, filling upward) or a tower (stacked above the basket, a new tower to its left once one reaches half the work area height; on a short screen at a big pet size a tower may go past half to hold two). Pets stand in tool order, Claude Code, then Codex, then OpenBot, then the rest, and in the tower shape each tool gets its own tower (a tool with more pets than one tower holds continues in the next tower to its left; other tools each get their own tower, and when towers run out while spots are free the tools keep their order without tower borders). Pets that do not fit go to the basket, chosen by state (waiting, working, resting) as before. Changes apply at once and are saved in the app data folder; a reset button restores the display and behavior defaults.

## Privacy

Session Pet keeps session data on your computer. It sends nothing over the network.

| LLM | What it reads |
|---|---|
| Claude Code | `~/.claude/sessions`, `~/.claude/projects` |
| Codex | `~/.codex/sessions`, `~/.codex/session_index.jsonl` |
| OpenBot on Windows | `%APPDATA%/OpenBot/openbot.db` (read-only) |
| OpenBot on macOS | Session Pet looks for `~/Library/Application Support/OpenBot/openbot.db` (read-only). The database location and session reading are unverified on a Mac. |
| Claude Code, Codex, OpenBot | `.git/HEAD` of each session's folder, for the branch name |
| Grok Build, Antigravity, Cursor | Windows only. Hook records in `%LOCALAPPDATA%/SessionPet/hooks`. |

Turning on a hook-based card adds a local PowerShell handler to that tool's user settings while keeping existing hook entries. By default the handler records only what the pet needs: session IDs, state and timestamps. The first 400 characters of a new request are stored only if you turn on the request-text option in the settings tab. Turning off the card stops recording. The app deletes new records automatically 3 hours after their last activity, and records in the older format can be cleared in the settings tab. The 1 or 3 hour display setting only controls how long a session stays on screen, not how long records stay on disk.

## Develop

```powershell
npm install
npm start          # real sessions
npm run demo       # sample sessions
npm test
npm run dist       # builds dist/SessionPet-Setup-<version>.exe
```

Code lives under `src/`, split by layer. Imports only point one way: renderer → preload → main → providers → core, and `test/layers.test.js` fails if that breaks.

```text
src/
  core/        rules only: session state, 3-hour basket, skin table and skin order
  providers/   one reader per LLM tool (claude, codex, openbot, hooks/ for Grok Build, Antigravity, Cursor)
  main/        Electron main process: windows, tray, settings
  preload/     the only bridge between pages and the main process
  renderer/    pet/, home/, art/ (pixel art drawn in code)
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). `npm run assets` re-exports the PNG skins and icon from the pixel art.

## License

- **Code**: [MIT](LICENSE). Use it, change it, ship it.
- **Characters and pixel art**: [CC BY-NC 4.0](assets/LICENSE). Free for non-commercial use with credit.
- **Name and logo**: see [TRADEMARKS.md](TRADEMARKS.md).
