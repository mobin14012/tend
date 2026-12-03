# Tend

A calm, local-first to-do app for Windows: a tiny always-on-top orb that expands into a quick task card, backed by a full task manager.

![Tend](src-tauri/icons/128x128.png)

## What it does

- **Floating widget** — a 76 × 76 always-on-top orb. Click to expand into a compact task panel, drag the orb to move it, and collapse by clicking away or pressing `Esc`.
- **Two-way sync** — completing a task in the widget updates the main window immediately, and vice versa.
- **Task manager** — create, edit, complete, and delete tasks; organize them with lists (categories), priorities, notes, and optional due dates.
- **Persistent and local** — tasks, settings, widget position, and window state live in a local SQLite database. No accounts, no telemetry, no network access.
- **Windows integration** — close to tray, tray menu, single instance, optional launch at login, and a `--background` startup mode used by autostart.
- **Themes** — dark, light, or follow the system.

## Run it

Download the Windows installer from the [latest release](https://github.com/mobin14012/tend/releases/latest).

For development you need Node.js 20+, Rust (MSVC), and the Visual Studio C++ build tools.

```bash
npm install
npm run desktop      # runs Vite + Tauri in development
```

## Build the installer

```bash
npm run package      # alias for `tauri build`
```

The NSIS installer is written to `src-tauri/target/release/bundle/nsis/`.

## Where your data lives

```text
%LOCALAPPDATA%\app.tend.desktop\tend.sqlite3
```

The database is created on first launch and seeded with three starter lists: Personal, Work, and Errands. Removing the app does not remove this file, so your tasks are safe across reinstalls.

## Shortcuts

| Action | Shortcut |
| --- | --- |
| New task | `Ctrl` + `N` |
| Close dialog / collapse widget | `Esc` |
| Open settings | Gear icon in the title bar |

## Stack

Tauri 2 · React 19 · TypeScript · Vite · Rust · SQLite (`rusqlite`, bundled) · NSIS
