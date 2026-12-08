# Session Pet 🐱🐹🐰

Tiny pixel pets that live on your desktop, **one pet per LLM session**.
A pet runs in place while its session is working and sits still while it rests.
When a Claude Code session stops to ask you something, its pet keeps moving with 💗 heart eyes until you answer.
A small emoji over a busy pet shows the kind of work (🤔 thinking, ✏️ editing, 🌐 web …).
Click a pet to see what that session is doing.

Each LLM gets its own animal. Pick it on the **Home** screen, and change it any time:
🐱 cat, 🐹 hamster, 🐥 chick, 🐶 dog, 🐵 monkey, 🐰 rabbit, 🦘 quokka, 🦫 capybara, 🐿️ squirrel.
Every animal has several skins: colors, coat patterns, or something on its head (the capybara's yuzu, hot-spring towel or bird friend). Defaults:

| LLM | Default pet |
|---|---|
| Claude Code | 🐱 cat |
| Codex | 🐹 hamster |
| OpenBot | 🐰 rabbit |

> **Beta.** Windows only for now.

## Install

1. Download `SessionPet-Setup-<version>.exe` from **Releases**.
2. Run it. Windows SmartScreen may warn because the beta is not code-signed: choose **More info → Run anyway**.
3. The **Home** window opens. Turn on the LLMs you use and pick an animal for each.

Open Home again any time by clicking the cat icon in the taskbar tray.

## What the bubble shows

- **Header**: the session title, a status chip (working 12 min, 💗 waiting 3 min, 💤 ended 41 min ago) and the tool name
- **TASK**: what you asked the session, up to three lines
- **Now card**: the one thing to read first, in large type
  - working: the current step with its kind (🤔 thinking, 🔌 MCP, 🧠 memory, 🖥️ server, 🌐 web, ✏️ edit …). Full paths are shortened to the file name. The two steps before it sit below in small grey text.
  - waiting (pink card): what the session waits for (your answer, a permission, a plan approval) and its last message.
  - resting: the session's last message
- **Progress**: how many to-dos are left, when the LLM keeps a to-do list
- **Bottom line**: model, git branch, tokens used in the last request and folder. Hover the tokens for the input/output split, or the folder for its full path.

Sessions waiting for you come first, then working ones, then resting ones.
A waiting session never moves to the basket, however long it waits.

Close it with ×, Esc, or by clicking the pet again. Drag pets anywhere; they remember their spot.

## Privacy

Session Pet only **reads local files** on your computer. It sends nothing over the network.

| LLM | What it reads |
|---|---|
| Claude Code | `~/.claude/sessions`, `~/.claude/projects` |
| Codex | `~/.codex/sessions`, `~/.codex/session_index.jsonl` |
| OpenBot | `%APPDATA%/OpenBot/openbot.db` (read-only) |
| All | `.git/HEAD` of each session's folder, for the branch name |

## Develop

```powershell
npm install
npm start          # real sessions
npm run demo       # sample sessions
npm test
npm run dist       # builds dist/SessionPet-Setup-<version>.exe
```

Pixel art is drawn in code (`renderer/pets.js`, `renderer/basket.js`). `npm run assets` re-exports the PNG skins and icon.

## License

MIT
