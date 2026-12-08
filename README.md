# Session Pet 🐱🐹🐰

Tiny pixel pets that live on your desktop, **one pet per LLM session**.
A pet runs in place while its session is working and sits still while it rests.
Click a pet to see what that session is doing.

Each LLM gets its own animal. Pick it on the **Home** screen, and change it any time:
🐱 cat, 🐹 hamster, 🐥 chick, 🐶 dog, 🐵 monkey, 🐰 rabbit. Defaults:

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

- **TASK**: what you asked the session
- **WORKING**: recent steps, tagged by kind (🤔 thinking, 🔌 MCP, 🧠 memory, 🖥️ server, 🌐 web, ✏️ edit …)
- **LAST**: the session's last message, while it rests
- **PROGRESS**: how many to-dos are left, when the LLM keeps a to-do list
- **TOKENS**: tokens used in the last request
- **MODEL**: the model the session runs on
- **BRANCH**: the git branch of the session's folder
- **FOLDER**: where the session works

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
