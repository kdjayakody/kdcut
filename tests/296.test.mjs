import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
test('clip styles keep both inner edges and truncate the label', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  assert.match(css, /\.clip \{[^}]*inset 2px 0[^}]*inset -2px 0/)
  assert.match(css, /\.clip-label \{[^}]*overflow: hidden;[^}]*text-overflow: ellipsis/)
  assert.match(readFileSync(new URL('../src/components/Timeline.tsx', import.meta.url), 'utf8'), /className="clip-label"/)
})
