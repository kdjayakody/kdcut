# KDCut

**100% browser-based, offline-first open-source video editor.**  
No uploads. No watermarks. No subscriptions.

[![License: MIT](https://img.shields.io/badge/License-MIT-ff6b4a.svg)](./LICENSE)
[![PWA](https://img.shields.io/badge/PWA-offline--first-5eead4.svg)](https://kdjayakody.github.io/kdcut/)
[![GitHub Pages](https://img.shields.io/badge/demo-GitHub%20Pages-3b82f6.svg)](https://kdjayakody.github.io/kdcut/)
[![Good first issues](https://img.shields.io/badge/good%20first%20issue-welcome-7057ff.svg)](https://github.com/kdjayakody/kdcut/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)

**Live demo:** [https://kdjayakody.github.io/kdcut/](https://kdjayakody.github.io/kdcut/)

KDCut is an open-source project started in Sri Lanka by KD Jayakody ([@kdjayakody](https://github.com/kdjayakody)) and open to contributors worldwide.

KDCut is a lightweight non-linear editor that runs entirely in your browser. Import local video, audio, and images, arrange them on a multi-track timeline, preview the composite on a canvas, and export a finished file — without sending media to a server.

## Features (v0.1)

- Drag-and-drop media bin for `.mp4`, `.webm`, `.mov`, `.mp3`, `.wav`, `.ogg`, `.png`, `.jpg`, and `.webp`
- **Load Sample Project** so first-time visitors can try the editor with no files on hand
- Real-time canvas preview with play/pause, scrubbing, timecode, volume, and mute
- Multi-track timeline: video/image, text overlay, and audio
- Clip select, drag-to-move, trim handles, split at playhead, and delete
- Inspector for start time, trim in/out, volume, opacity, and text styling
- Client-side export with WebCodecs (frame-accurate MP4 or WebM) and a MediaRecorder fallback
- Local project restore via `localStorage` + IndexedDB
- Installable PWA that keeps working offline after the first load

## Quick start

```bash
npm install
npm run dev
```

`npm run dev` and `npm run build` compile the Rust core when `wasm-pack` is installed. See [CONTRIBUTING.md](./CONTRIBUTING.md).

Then open the local URL printed by Vite (usually `http://localhost:5173`).

Production build:

```bash
npm run build
npm run preview
```

## Architecture

| Layer | Role |
| --- | --- |
| `src/store/projectStore.ts` | Zustand project state: assets, clips, playhead, selection |
| `src/engine/runtime.ts` | HTML media pool + canvas compositor |
| `crates/kdcut-core` | Rust/Wasm timeline engine; TypeScript fallback if the module cannot load |
| `src/lib/media.ts` | Local file import, metadata probing, object URLs |
| `src/lib/idb.ts` | IndexedDB blob storage (files never leave the device) |
| `src/lib/exportTimeline.ts` | Frame-accurate WebCodecs export, with a MediaRecorder fallback |
| `src/components/*` | Studio layout: media bin, preview, inspector, timeline |

Vite uses `base: "/"` for local development and `base: "/kdcut/"` in GitHub Actions so the production build deploys cleanly to GitHub Pages.

## Offline policy

The production build ships a Content Security Policy that keeps scripts, workers, media and network requests on the app origin (`blob:` and `data:` are allowed for local files). CI fails if a built file points at a third-party host, or if a scripted edit session makes a request outside the app.

```bash
npm run build
npm run check:offline
npm run test:e2e
```

Golden-frame references and the steps for updating them are in [docs/golden-frames.md](./docs/golden-frames.md). Bundle size budgets live in `budgets.json`.

## Contribute

KDCut is built for outside contributors. Start with the [good first issue](https://github.com/kdjayakody/kdcut/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) list, then read [CONTRIBUTING.md](./CONTRIBUTING.md) and [ROADMAP.md](./ROADMAP.md).

## License

[MIT](./LICENSE) © 2026 KD Jayakody
