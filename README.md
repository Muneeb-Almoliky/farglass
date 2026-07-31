# Farglass

Stream your Android phone's screen to your laptop and control it with your mouse
and keyboard. An Electron desktop client built on
[scrcpy-server](https://github.com/Genymobile/scrcpy), the on-device component of
scrcpy, which does the screen capture and input injection. Nothing needs to be
installed on the phone and it does not need root.

<img src="docs/hero.png" width="900" alt="Farglass mirroring an Android phone, with the device sidebar on the left and the control toolbar along the bottom">

## Requirements

- Node.js 18+ (uses global `fetch` in the setup script)
- An Android 5.0+ device with **USB debugging** enabled
  (Settings → About phone → tap *Build number* 7 times → Developer options → USB debugging)

## Getting started

```sh
npm install
npm run setup   # downloads scrcpy-server (SHA-256 verified) and adb into ./vendor
npm run dev     # or `npm start` to run the production build
```

Plug the phone in over USB, accept the debugging prompt on its screen, and click
the device in the sidebar.

### Scripts

| Command             | Purpose                                                       |
| ------------------- | ------------------------------------------------------------- |
| `npm run dev`       | Vite dev server + Electron with hot reload                    |
| `npm run build`     | Bundle main, preload and renderer into `out/`                 |
| `npm start`         | Build, then launch that build (`electron-vite preview`)       |
| `npm run dist`      | Build, then package an installer into `release/`              |
| `npm run check`     | Typecheck, lint and test (the one to run before committing)   |
| `npm run typecheck` | `tsc --noEmit` across the whole project                       |
| `npm run lint`      | oxlint over `src/`                                            |
| `npm test`          | Vitest unit tests (`npm run test:watch` to keep them running) |
| `npm run format`    | Prettier over `src/` (not applied to the tree yet, see below) |

`npm run dist` packages whatever is in `vendor/`, so run `npm run setup` first.
Linux targets additionally need an `author` field in `package.json`.

Prettier is configured but has not been run across the codebase yet, since
doing so would reformat every file at once. Run `npm run format` if you want
to adopt it.

### Going wireless

Two ways:

- **From USB**: with the phone plugged in, click **Enable Wi-Fi for selected
  device**. This switches adbd to TCP mode and reconnects over your network;
  unplug the cable afterwards.
- **No cable at all** (Android 11+): click **Pair wirelessly…** and either scan
  the QR code from the phone's *Wireless debugging → Pair device with QR code*
  screen, or type in the pairing code it shows. Discovery runs over mDNS, the
  same mechanism Android Studio uses, so both machines have to be on the same
  network. A VPN on the laptop will usually break it.

<img src="docs/pairing.png" width="620" alt="The pair-wirelessly dialog, with a QR code on one side and a pairing-code form on the other">

## Controls

| Input                    | Action on device            |
| ------------------------ | --------------------------- |
| Left click / drag        | Tap / swipe                 |
| Right click              | Back                        |
| Middle click             | Home                        |
| Scroll wheel             | Scroll                      |
| Typing                   | Text input                  |
| Arrows, Enter, Esc, etc. | Corresponding Android keys  |
| Ctrl+C                   | Copy on device → laptop clipboard |
| Ctrl+V                   | Paste laptop clipboard on device  |

Device audio plays through the laptop on Android 11+ (raw PCM over a third
socket) and the speaker button in the toolbar mutes it. Older devices fall back
to video-only automatically.

The toolbar also has power, volume, navigation, notification shade, rotation and
"screen off while mirroring". The menu button, or Ctrl+B, collapses the sidebar
to give the video the whole window.

## How it works

```
laptop                                phone
┌───────────────────────────┐         ┌──────────────────────────┐
│ Electron main process     │  adb    │ scrcpy-server            │
│  · pushes scrcpy-server   ├────────►│  (app_process, no app    │
│  · adb forward tunnel     │         │   install needed)        │
│  · TCP server             │◄────────┤  · MediaCodec H.264      │
│        │ IPC              │ video + │  · InputManager events   │
│ renderer (Chromium)       │ control │                          │
│  · WebCodecs decode       │ sockets │                          │
│  · canvas + input capture │         └──────────────────────────┘
└───────────────────────────┘
```

The server version is pinned in `scripts/setup.mjs` (currently 3.3.4, the last
release of the 3.x wire protocol this client implements).

## Project layout

TypeScript throughout, built by [electron-vite](https://electron-vite.org/).
React renders the UI chrome only; the streaming path is plain imperative code.

```
src/main/       Electron main process: windows, adb, the scrcpy session
src/preload/    the bridge exposed to the renderer
src/renderer/   the UI
  core/         the streaming path: decode, input, audio, protocol
  components/   React components, each with its own .module.css
  styles/       reset, palette, and the few shared classes
src/shared/     types used on both sides of the process boundary
```

A few files worth knowing about before you go looking:

- `src/shared/ipc.ts` is the IPC contract. The preload bridge is declared
  `satisfies Bridge`, so main, bridge and renderer are all checked against this
  one file. Every `on*` method returns an unsubscribe function, which is what
  lets the renderer run under `StrictMode` and lets the pairing dialog mount and
  unmount freely.
- `src/main/paths.ts` resolves `vendor/` and `build/`, which sit in different
  places in development and in a packaged app.
- `src/main/adb-parse.ts` holds the parsers for adb's text output, split out
  from `adb.ts` so they can be unit tested.

Two rules the file names don't tell you: nothing under `renderer/core/` may
import React, so a re-render can't cost a frame; and every component keeps its
styles in a `.module.css` beside it, so deleting a component takes its styles
with it. Only `styles/global.css` is global.

## Credits

Screen capture and input injection are performed by
[scrcpy](https://github.com/Genymobile/scrcpy)'s server component
(Apache-2.0, © Genymobile). This project is an independent client.
