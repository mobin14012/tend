<p align="center">
  <img src="src-tauri/icons/128x128.png" width="72" height="72" alt="">
</p>
<h1 align="center">Tend</h1>
<p align="center"><strong>A little room to think.</strong> Keep your tasks and notes one click away.</p>
<p align="center">
  <a href="https://mobin14012.github.io/tend/">Website</a> ·
  <a href="https://github.com/mobin14012/tend/releases/latest">Download</a> ·
  <a href="#install-on-windows">Install</a> ·
  <a href="#use-tend">Controls</a> ·
  <a href="#troubleshooting">Troubleshooting</a>
</p>

![Tend’s Today view on Windows, with a task list, due times and priorities, progress indicators, and Notes in the sidebar](docs/assets/tasks.webp)

Tend is a local-first task manager for Windows. Plan your day in the main window, then keep a tiny floating widget nearby to check off tasks or jot down a note while you work. **No Tend account is required.** Voice capture and spoken briefings are optional.

## Install on Windows

**Tend comes with an installer for 64-bit Windows 10 and 11.**

1. Open the [latest GitHub release](https://github.com/mobin14012/tend/releases/latest).
2. Under **Assets**, download the file ending in `_x64-setup.exe` and run it. The installer is unsigned, so Windows may show a SmartScreen prompt.
3. Open **Tend** from the Start menu. Click the floating checkmark orb to expand it.

Already using Tend? Run the new installer over your existing copy. Your tasks, lists, notes, and settings stay in your local database.

## Use Tend

| Control | What it does |
| --- | --- |
| **Floating checkmark** | Click to open the widget. Drag the orb to move it; Tend remembers where you put it. |
| **New task** or `Ctrl` + `N` | Add a task from the main window. Set a list, priority, due date, or time if you need one. |
| **+** in the widget | Add a quick task without opening the main window. |
| **Task checkbox** | Mark a task done. The change appears in both the widget and the main window. |
| **Notes** | Open the same notes from the main sidebar or the top of the widget. Changes are saved when you click **Save note**. |
| **Microphone** | Speak a task, then review or edit the transcript before confirming. Voice capture requires setup. |
| **Read** | Hear today’s pending tasks aloud. |
| **Collapse** or `Esc` | Return the widget to its orb, or close the dialog you’re in. |
| **Settings** | Choose a light, dark, or system theme, set up voice, or have Tend launch at sign-in. |

**Today**, **Upcoming**, and **Completed** help you find the right tasks without sorting through everything. Closing the main window keeps Tend running in the Windows system tray.

<details>
<summary><strong>See the widget and Notes in action</strong></summary>

<p align="center">
  <img src="docs/assets/widget.webp" width="240" alt="Tend’s expanded floating widget with tasks and a Notes button at the top.">
  <img src="docs/assets/widget-notes.webp" width="240" alt="A saved note titled Saturday in the city open for editing in the floating widget.">
</p>

The widget starts as a 60 × 60 orb. Expand it and click **Notes** to save a link, idea, or reminder. You can edit the same note in either window. Tend asks before discarding an unsaved edit or deleting a note, and prevents an older copy from overwriting a newer edit in the other window.

</details>

## Voice and briefings

Open **Speak a task**, allow microphone access, and try “Buy flowers tomorrow.” After you stop recording, review or edit the transcript and confirm the action. Voice can add, find, move, complete, or delete tasks. Tend asks for clarification when a date is ambiguous. English commands and some common Bangla add and list phrases are supported; other Bangla or Banglish phrases may need editing.

<details>
<summary><strong>Set up voice recognition</strong></summary>

**ChatGPT sign-in via Codex:** Install the [official Codex CLI](https://github.com/openai/codex#installing-and-running-codex-cli). In Tend, open **Speak a task → Sign in with ChatGPT**, finish signing in, then click **I've signed in · check again**. If you’re already signed in through Codex, Tend can detect that. You’ll need a compatible ChatGPT subscription and workspace. This integration uses an unofficial transcription endpoint that may change or stop working. Signing in checks access; the first recording confirms transcription works.

**OpenAI-compatible provider:** Choose **Use an OpenAI-compatible provider instead**. Enter the full transcription URL, model, and an API key if the provider requires one. The endpoint must accept multipart WAV audio and return JSON with a non-empty `text` property. Tend stores the endpoint and model in its local settings and keeps the key in Windows Credential Manager. A ChatGPT sign-in does not replace a provider API key.

For a managed or temporary setup, set these environment variables **before** launching Tend. Environment settings take precedence over the in-app connection.

```powershell
$env:SPEECH_TO_TEXT_URL = 'https://api.openai.com/v1/audio/transcriptions'
$env:SPEECH_TO_TEXT_MODEL = 'gpt-4o-mini-transcribe'
$env:SPEECH_TO_TEXT_API_KEY = 'YOUR_PROVIDER_KEY'
npm run desktop
```

Use HTTPS for remote providers. A compatible local server can use a loopback address such as `http://127.0.0.1:PORT/v1/audio/transcriptions` and work offline. Omit the key if the server doesn’t require one. **Auto Detect** omits the language hint; **English** sends `en` and **Bangla** sends `bn`. `SPEECH_TO_TEXT_PROMPT` can add a vocabulary hint of up to 500 characters for providers that support it. Do not put credentials in `VITE_` variables.

</details>

<details>
<summary><strong>Hear your tasks when Tend opens</strong></summary>

In **Settings → Voice &amp; sound**, turn on **Read tasks when Tend opens**. Starting with the next launch, Tend reads pending tasks due today the first time the main window is active each day. Quiet tray startup does not trigger it. You can pause or stop playback.

**Daily briefing** is a separate option for a chosen time while the main window is open and active. Both automatic options share a once-per-day limit. Tend uses installed Windows speech voices, falls back to the system default, and does not bundle a Bangla voice.

</details>

## Privacy and local data

Tend stores your tasks, lists, notes, settings, and widget position in a local database. It does not collect telemetry. Notes are **unencrypted**; don’t use them for passwords or recovery codes.

```text
%LOCALAPPDATA%\app.tend.desktop\tend.sqlite3
```

Tend creates the database on first launch and starts you with Personal, Work, and Errands lists. The database is kept across normal upgrades and uninstalls.

If you use voice capture, Tend sends the recording to your chosen transcription provider and does not save the recording or transcript. With ChatGPT via Codex, Tend uses the short-lived token from the local Codex app server for the request and does not store it or expose it to the app’s UI.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The main window disappeared | Open Tend from the Windows system tray or Start menu. Closing the window leaves Tend running. |
| The floating orb is missing | Open Tend and turn on **Floating widget** in the sidebar. |
| The microphone doesn’t work | Check Windows microphone permissions, then check the connection under **Speak a task**. |
| ChatGPT sign-in succeeds, but transcription fails | Try a short recording. If the Codex transcription endpoint is unavailable, choose **Use an OpenAI-compatible provider instead**. |
| The automatic briefing didn’t play | Check that there are pending tasks due today and that the main window is active. Tend only runs one automatic briefing per day. |

## Build and test

For development on Windows, use Node.js 24, Rust with the MSVC toolchain, and the Visual Studio C++ Build Tools.

```powershell
npm ci
npm run desktop
npm test
npm run lint
npm run build
```

Run `npm run package` to build the Windows installer. The setup file is written to `src-tauri/target/release/bundle/nsis/`.

## How it works

- [`src/MainApp.tsx`](src/MainApp.tsx) and [`src/Widget.tsx`](src/Widget.tsx) are the task workspace and floating panel. They share task and settings updates through app events.
- [`src/components/NotesDialog.tsx`](src/components/NotesDialog.tsx) is the shared Notes editor used by both windows.
- [`src-tauri/src/database.rs`](src-tauri/src/database.rs) stores tasks, notes, lists, and settings in SQLite. [`src-tauri/src/system.rs`](src-tauri/src/system.rs) manages widget placement, the system tray, and startup behavior.

Built with Tauri, React, TypeScript, Rust, and SQLite.

## License

[MIT](LICENSE)
