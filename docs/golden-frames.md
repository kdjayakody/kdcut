# Golden-frame tests

Golden-frame tests render a small set of compositor scenes and compare the pixels with stored PNG references. The same scenes are also drawn through the export frame path so preview and export stay aligned.

## Scenes

The harness in `golden.html` builds generated media in the browser. No binary footage is downloaded.

| Scene | What it covers |
| --- | --- |
| `solid` | A full-frame image |
| `transform` | Position, scale and rotation |
| `text` | Title placement and stroke |
| `fade` | Opacity during a fade-in |
| `overlap` | Two image tracks stacked together |

References live in `e2e/golden-refs/`.

## Run

```bash
npm run build:wasm
npx playwright install chromium
npm run test:golden
```

Playwright starts the Vite harness on port 4174.

## Add a scene

1. Add the scene name to `GoldenScene` and `sceneState()` in `e2e/golden-main.ts`.
2. Add the same name to the `scenes` list in `e2e/golden.spec.ts`.
3. Update the references.

## Update references

When a compositor change is intentional:

```bash
npm run update:golden
```

Review the new PNGs before committing them. A failed comparison writes a diff image under `test-results/golden-diffs/`. CI uploads that folder when the job fails.

The tests run offline. The harness draws with Canvas 2D and generated PNG data URLs only.
