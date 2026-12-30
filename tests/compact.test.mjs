import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('compact workspace reserves a row for preview and stacks side panels on tablets', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const tablet = String.raw`\.app-shell\[data-layout="tablet"\] `
  assert.match(css, new RegExp(tablet + String.raw`\.workspace\s*{[^}]*repeat\(2, minmax\(0, 1fr\)\)`))
  assert.match(css, new RegExp(tablet + String.raw`\.preview-column\s*{[^}]*grid-column: 1 \/ -1`))
  assert.match(css, /\.timeline-toolbar\s*{[^}]*overflow: auto/)
  assert.match(css, /\.app-shell\[data-layout="phone"\]\s*{/)
})

test('desktop panels clip overflow so the media bin cannot cover the timeline', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.media-bin,\s*\.inspector\s*{[^}]*overflow:\s*hidden/)
  assert.match(css, /\.preview-column\s*{[^}]*overflow:\s*hidden/)
  assert.match(css, /\.asset-list\s*{[^}]*min-height:\s*0/)
})

test('touch editing enlarges clip handles and keeps the page from scrolling sideways', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const coarse = css.split('@media (pointer: coarse)')[1]
  assert.ok(coarse)
  assert.match(coarse, /\.clip-handle\s*{[^}]*width:\s*(1[6-9]|2[0-9])px/)
  assert.match(css, /\.clip-handle\s*{[^}]*z-index:\s*3/)
  assert.match(css, /overflow-x:\s*hidden/)
})

test('desktop media cards keep Insert, Overwrite and Append on one full-width row', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.asset-edit-actions\s*{[^}]*flex-wrap:\s*nowrap/)
  assert.match(css, /\.asset-edit-actions\s*{[^}]*grid-column:\s*1 \/ -1/)
})

test('phone transport stays on two rows and the timeline toolbar wraps instead of scrolling', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.app-shell\[data-layout="phone"\] \.transport-buttons\s*{[^}]*grid-column:\s*2/)
  assert.match(css, /\.app-shell\[data-layout="phone"\] \.timeline-toolbar\s*{[^}]*flex-wrap:\s*wrap/)
  assert.match(css, /\.app-shell\[data-layout="tablet"\] \.timeline-toolbar\s*{[^}]*flex-wrap:\s*wrap/)
  assert.match(css, /@container\s*\(max-width:\s*1554px\)/)
})

test('media filters use equal columns and wrap into two balanced rows on narrow panels', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.media-find\s*{[^}]*container-type:\s*inline-size/)
  assert.match(css, /\.media-kinds\s*{[^}]*grid-template-columns:\s*repeat\(4, minmax\(0, 1fr\)\)/)
  assert.match(css, /@container\s*\(max-width:\s*220px\)\s*{\s*\.media-kinds\s*{[^}]*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/)
})

test('the mobile media sheet keeps a fixed height while its asset list can scroll', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /#mobile-media-sheet\s*{[^}]*height:\s*min\(62dvh, 520px\)/)
  assert.match(css, /\.asset-list\s*{[^}]*overflow:\s*auto/)
})
