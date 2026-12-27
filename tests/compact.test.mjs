import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('compact workspace reserves a row for preview and stacks side panels on phones', () => {
  const css = readFileSync(new URL('../src/index.css', import.meta.url), 'utf8')
  const compact = css.split('@media (max-width: 900px)')[1]
  const [tablet, phone] = compact.split('@media (max-width: 520px)')
  assert.match(tablet, /\.workspace\s*{[^}]*repeat\(2, minmax\(0, 1fr\)\)/)
  assert.match(tablet, /\.preview-column\s*{[^}]*grid-column: 1 \/ -1/)
  assert.match(tablet, /\.timeline-toolbar\s*{[^}]*overflow: auto/)
  assert.match(phone, /\.workspace\s*{[^}]*grid-template-columns: minmax\(0, 1fr\)/)
})
