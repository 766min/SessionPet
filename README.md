# Session Pet 🐱🐹🐰

Tiny pixel pets that live on your desktop, **one pet per LLM session**.
A pet runs in place while its session is working and sits still while it rests.
When Session Pet detects that a session needs your input, its pet keeps moving with 💗 heart eyes until the request is resolved.
A small emoji over a busy pet shows the kind of work (🤔 thinking, ✏️ editing, 🌐 web …).
Click a pet to see what that session is doing.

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

OpenBot runs models from several companies, so its pet wears a small letter badge at the bottom left for the current one: **A** Anthropic, **O** OpenAI, **G** Google (also X xAI, M Meta or Mistral, D DeepSeek). The letter comes from the model name; an unknown model shows no badge.

> **Beta.** Windows only for now.

## Install

1. Download `SessionPet-Setup-<version>.exe` from **Releases**.
2. Run it. Windows SmartScreen may warn because the beta is not code-signed: choose **More info → Run anyway**.
3. The **Home** window opens. Turn on the LLMs you use and pick an animal for each.

Open Home again any time by clicking the cat icon in the taskbar tray.

### Connect Grok Build, Antigravity or Cursor

Turn on the relevant card in **Home**, then send a new request in the tool. Restart the tool if its hooks have not reloaded. Cursor and its successor, Grok Build desktop, share one card. The Grok Build terminal has a separate card. The Gemini card covers Google Antigravity App and IDE, which share hook settings with Antigravity CLI. Consumer Grok and Gemini chat are outside these integrations.

These cards show one pet per main conversation and the request, workspace, model and latest tool name when the source supplies them. Grok Build terminal shows heart eyes on a reported permission prompt. Cursor / Grok Build desktop and Antigravity show working and resting states. These hooks do not collect token counts, to-do progress or full replies.

## What the bubble shows

- **Header**: the session title, a status chip with the state word in capitals (🤔 THINKING 12 min, ✍️ WRITING, WORKING, 💗 WAITING 3 min, 💤 ENDED 41 min ago) and the tool name. OpenBot pets add the company of the model they run on now (`OpenBot · Anthropic`)
Below the header, each row has its label in a left column:

- **NOW / WAIT / LAST**: the one thing to read first, in bold soft brown like the title (a step darker than TASK)
  - NOW (working): the current step with its emoji (🤔 thinking, 🔌 MCP, 🧠 memory, 🖥️ server, 🌐 web, ✏️ edit …), led by a small uppercase kind tag, like `🤔 THINKING - Reviewing results`. Full paths are shortened to the file name. The two steps before it sit below in small grey text.
  - WAIT (💗 pink): the session's last message and what it waits for. Claude Code reports questions and approvals. Codex and OpenBot support explicit questions recorded locally. Grok Build terminal reports permission prompts.
  - LAST (💤 resting): the session's last message
- **TODO**: a bar and `3/5` (done/total), when the LLM keeps a to-do list
- **TASK**: what you asked the session, up to three lines in grey, under a thin line
- **Bottom line**: model, git branch, new tokens used in the last request and the folder name only. New tokens leave out cache reads (the same conversation read again at every step). OpenBot pets add an estimated cost, such as `약 $0.37`: the price at API rates, not what a subscription or free plan pays. Hover the tokens for the input/output/cache split, or the folder for its full path.

Each pet represents a main session. Task, progress, token usage and the last reply come from that session. Subagents and delegated work do not get their own pets. An OpenBot shared channel still has one pet for its directly assigned work.

Sessions waiting for you come first, then working ones, then resting ones.
A session that rests for 20 minutes moves to the basket, and leaves it 3 hours after its last activity.
A waiting session never moves to the basket, however long it waits.

Close it with ×, Esc, or by clicking the pet again. Drag pets anywhere; they remember their spot.

## Plan limits on the home window

The home window shows how much of your plan is left, once per tool rather than on every pet.

- **Codex**: the plan name and a bar for each window it reports (5-hour and weekly), with the percent left and when it resets. A plan with only a weekly window shows that one bar. The bar turns amber at 30% left and red at 10%.
- **Claude Code**: shows `한도 정보 없음` (no limit info) for now. Its limits are not in the session logs.
- **No limits reported** (API keys, some free plans): `한도 정보 없음`. Nothing is guessed.
- OpenBot and the hook-based tools show no bar: they use several models or report no plan.

## Privacy

Session Pet keeps session data on your computer. It sends nothing over the network.

| LLM | What it reads |
|---|---|
| Claude Code | `~/.claude/sessions`, `~/.claude/projects` |
| Codex | `~/.codex/sessions`, `~/.codex/session_index.jsonl` |
| OpenBot | `%APPDATA%/OpenBot/openbot.db` (read-only) |
| Claude Code, Codex, OpenBot | `.git/HEAD` of each session's folder, for the branch name |
| Grok Build, Antigravity, Cursor | Hook records in `%LOCALAPPDATA%/SessionPet/hooks` |

Turning on a hook-based card adds a local PowerShell handler to that tool's user settings while keeping existing hook entries. The handler stores session IDs, state, timestamps and short request text, folder, model and tool names. Turning off the card stops recording. Existing local records stay on disk, and the app displays up to 3 hours of recent activity from these integrations.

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
