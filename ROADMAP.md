# KDCut roadmap

KDCut ships as a small, working editor first, then grows into a complete offline NLE.

## v0.1 — Studio foundation (current)

- Local media import and sample project
- Canvas preview and transport controls
- Multi-track timeline with move, trim, split, and delete
- Text overlays and inspector
- Client-side WebM/MP4 export via MediaRecorder
- PWA + GitHub Pages demo
- Contributor docs and CI

## v0.2 — Everyday editing

- Undo / redo history
- Timeline zoom and fit-to-screen
- Keyboard playback shortcuts (`Space`, `J`/`K`/`L`)
- Audio waveforms on timeline clips
- Fade-in / fade-out
- Clip speed control
- Aspect ratio presets: 16:9, 9:16, 1:1
- Basic color filters

## v1.0 — Production offline editor

- WebCodecs MP4 muxing for faster, more reliable export
- SRT caption import and a dedicated caption track
- Multi-language UI (i18n), starting with English and Sinhala
- Nested sequences or compound clips
- Proxy / performance mode for longer timelines
- Project file export/import (`.kdcut` JSON + packaged media)

Have an idea that is not listed here? Open a feature request and link it from this file in your PR.
