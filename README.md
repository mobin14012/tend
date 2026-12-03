# Tend

A calm, local-first to-do app for Windows: a tiny always-on-top orb that expands into a quick task card, backed by a full task manager.

![Tend](src-tauri/icons/128x128.png)

## What it does

- **Floating widget** — a 76 × 76 always-on-top orb. Click to expand into a compact task panel, drag the orb to move it, and collapse by clicking away or pressing `Esc`.
- **Two-way sync** — completing a task in the widget updates the main window immediately, and vice versa.
- **Task manager** — create, edit, complete, and delete tasks; organize them with lists (categories), priorities, notes, and optional due dates.
- **Persistent and local** — tasks, settings, and widget position live in a local SQLite database. No accounts or telemetry. Voice recognition sends recordings only to the speech provider you configure.
- **Windows integration** — close to tray, tray menu, single instance, optional launch at login, and a `--background` startup mode used by autostart.
- **Themes** — dark, light, or follow the system.
- **Voice & sound** — record short commands, review the transcript and action before saving, add tasks to Today/Yesterday/Tomorrow or an explicit date, search/move/complete/delete with confirmation, and hear today's pending tasks aloud. Optional daily briefing works while the main window is open and active.

## Set up voice recognition

Tend does **not** use your ChatGPT subscription or bundle a speech model. To enable transcription, set these environment variables **before launching Tend** (for example, in PowerShell before `npm run desktop`):

```powershell
$env:SPEECH_TO_TEXT_URL = 'https://api.openai.com/v1/audio/transcriptions'
$env:SPEECH_TO_TEXT_MODEL = 'gpt-4o-mini-transcribe'
$env:SPEECH_TO_TEXT_API_KEY = 'YOUR_PROVIDER_KEY'
npm run desktop
```

For a compatible local server, use its full `http://127.0.0.1:PORT/v1/audio/transcriptions` URL and model; omit `SPEECH_TO_TEXT_API_KEY` if it does not require authentication. Only HTTPS or local loopback HTTP is accepted. The provider must accept multipart WAV (`file`, `model`, optional `language`) and return JSON with a non-empty `text` field. Auto Detect omits the language hint; English sends `en`, Bangla sends `bn`. Optionally set `SPEECH_TO_TEXT_PROMPT` (up to 500 characters) for vocabulary hints if your provider supports the `prompt` field; this text is sent to the provider with each recording. The key stays in the Rust process and is never stored in the database or sent to the webview. Do not put credentials in `VITE_` variables. Remote providers receive the audio recording; local providers can work offline.

Open **Speak a task** from the capture bar, allow microphone access in Windows, speak, and press **Stop**. Review or edit the transcript before confirming the action. Recordings and transcripts are not saved. English commands and a few common Bangla add/list phrases are recognized locally; other Bangla/Banglish commands may need editing into a supported command even if the provider transcribes them correctly. Due times are optional and use local 24-hour time. Relative dates use the computer's local calendar; ambiguous dates ask for clarification.

**Read today's tasks** uses installed WebView2/Windows speech voices and reads pending tasks dated exactly today. Playback can be paused or stopped. Daily briefing is off by default, plays once per local day after the chosen time only while Tend's **main window is open and active**, and cannot reliably run when the app is closed, hidden in the tray, or the WebView is suspended. A Bangla voice is not bundled; unavailable voices use the system default.

## Run it

Download the Windows installer from the [latest release](https://github.com/mobin14012/tend/releases/latest).

For development you need Node.js 20+, Rust (MSVC), and the Visual Studio C++ build tools.

```bash
npm install
npm run desktop      # runs Vite + Tauri in development
npm test             # parser/date tests and Rust database/transcription tests
npm run lint         # lint frontend
npm run build        # type check and production frontend build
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
