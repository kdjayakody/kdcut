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
