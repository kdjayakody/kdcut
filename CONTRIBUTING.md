# Contributing to KDCut

Thanks for helping build a private-by-default video editor. First-time contributors are welcome.

## Quick start

1. Fork the repository on GitHub.
2. Clone your fork:

```bash
git clone https://github.com/<your-username>/kdcut.git
cd kdcut
```

3. Install and run:

```bash
npm install
npm run dev
```

The production app and `npm run dev` build a small Rust WebAssembly core. Install the toolchain once:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
rustup target add wasm32-unknown-unknown
cargo install wasm-pack --locked
```

`npm test` still runs the TypeScript tests if Rust is not installed. `npm run build` needs `wasm-pack` in CI so GitHub Pages ships the `.wasm` file from the same origin.

The production build also writes a SIMD WebAssembly core. Browsers without SIMD keep the baseline module. Cross-origin isolation for optional WASM threads is provided by `public/coi-serviceworker.js`, which adds COOP and COEP headers on GitHub Pages and offline. If isolation is unavailable, KDCut stays on the single-threaded core.

4. Open the Vite URL in your browser. Click **Load Sample Project** to confirm playback, split, text overlays, and export.

## Find something to work on

- Browse [good first issues](https://github.com/kdjayakody/kdcut/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22)
- Check [ROADMAP.md](./ROADMAP.md) for the v0.1 → v1.0 plan
- Comment on an issue before starting so work is not duplicated

## Pull request checklist

- [ ] The change is focused and described in plain language
- [ ] `npx tsc --noEmit` passes
- [ ] `npm run build` passes
- [ ] Existing editor flows still work: import or sample project, preview, split, text overlay, export
- [ ] Media still stays on the user's device (no uploads)
- [ ] UI copy stays clear for first-time users

## Project layout

- `src/components` — studio UI
- `src/store` — Zustand state
- `src/engine` — playback, canvas compositing, and the timeline command protocol
- `crates/kdcut-core` — Rust timeline engine compiled to WebAssembly
- `src/lib` — import, persistence, export helpers

If you are unsure where a change belongs, open a draft PR and ask.

## Code of conduct

Please follow [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).
