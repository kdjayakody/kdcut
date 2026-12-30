import assert from 'node:assert/strict'
import test from 'node:test'
import { followPosition } from '../src/lib/follow.ts'
test('page forward, stay still in view and clear sticky headers', () => {
  assert.equal(followPosition(548, 0, 548, 148), 300)
  assert.equal(followPosition(500, 300, 548, 148), 300)
  assert.equal(followPosition(400, 300, 548, 148), 152)
  assert.equal(followPosition(148, 300, 548, 148), 0)
})
