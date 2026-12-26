import assert from 'node:assert/strict'
import test from 'node:test'
import { formatDuration } from '../src/lib/time.ts'

test('preserve exact tenths across minute boundaries', () => {
  assert.equal(formatDuration(1.2), '0:01.2')
  assert.equal(formatDuration(2.3), '0:02.3')
  assert.equal(formatDuration(60.3), '1:00.3')
})

test('truncate partial tenths and clamp negative times', () => {
  assert.equal(formatDuration(-1), '0:00.0')
  assert.equal(formatDuration(59.999), '0:59.9')
  assert.equal(formatDuration(60), '1:00.0')
  assert.equal(formatDuration(60.39), '1:00.3')
})
