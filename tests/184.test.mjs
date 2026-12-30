import assert from 'node:assert/strict'
import test from 'node:test'
import { boundaryTime } from '../src/lib/boundary.ts'
test('jump to actual boundaries except while editing or using modifiers', () => {
  const clips = [{ start: 2, duration: 4 }, { start: 1, duration: 1 }]
  assert.equal(boundaryTime({ key: 'End' }, clips), 6)
  assert.equal(boundaryTime({ key: 'Home' }, clips), 0)
  assert.equal(boundaryTime({ key: 'End' }, []), 0)
  for (const guard of [{ ctrlKey: true }, { target: { isContentEditable: true } }, { target: { closest: () => true } }])
    assert.equal(boundaryTime({ key: 'Home', ...guard }, clips), undefined)
})
