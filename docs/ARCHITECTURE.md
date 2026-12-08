# Architecture

```
src/
  core/        rules only: session state and the 3-hour basket, skin table, skin order. No Electron, no files.
  providers/   one reader per LLM tool. Reads local records and returns sessions.
    claude.js  codex.js  openbot.js
    hooks/     Grok Build, Antigravity, Cursor: hook setup, hook script, hook reader
    index.js   combines every provider into one session list
  main/        Electron main process: pet windows, Home window, tray, saved positions and settings
  preload/     the only bridge between pages and the main process (pet.js, home.js)
  renderer/    pages, no Node access
    pet/       pet window: pet, emoji, bubble
    home/      Home window
    art/       pixel art drawn in code (see assets/LICENSE)
assets/        PNG skins, basket, icons (see assets/LICENSE)
scripts/       asset export, skin sheet preview, dev launcher
test/          node --test, with sample records written to a temp folder
```

## Dependency rule

Imports only point one way:

```
renderer -> preload -> main -> providers -> core
```

- `core` imports nothing from the app. Its rules are tested without Electron.
- A provider never imports another provider or `main`. A tool changing its log format only touches its own file.
- Pages never touch files or Node: they talk to `main` through `preload`.
- `src/core/skins.js` is the one table shared by `main` and the pages.

## Adding an LLM tool

1. Add a reader in `src/providers/` that returns sessions in the same shape as `claude.js`.
2. Add it to `src/providers/index.js`.
3. Give it a default animal in `src/core/skins.js`.
4. Add a test in `test/` with sample records.
