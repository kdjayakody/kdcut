import { expect, it } from 'vitest'
import { formatTick, rulerStepForZoom, rulerTicks } from './ruler'

it('retains whole seconds and four seconds of padding', () => {
  expect(rulerTicks(1.2)).toEqual([0, 1, 2, 3, 4, 5, 6])
})

it.each([86400, 5e9])('bounds ticks at %i seconds without shifting labels', duration => {
  const ticks = rulerTicks(duration)
  expect(ticks.length).toBeLessThanOrEqual(1001)
  expect(ticks[0]).toBe(0)
  expect(ticks[2]).toBe(2 * ticks[1])
  expect(ticks.at(-1)! + ticks[1]).toBeGreaterThan(duration)
})

it('keeps zoom-dependent intervals on short and long timelines', () => {
  expect(rulerTicks(5, 5)).toEqual([0, 5])
  expect(rulerTicks(10, 2)).toEqual([0, 2, 4, 6, 8, 10, 12, 14])
  const ticks = rulerTicks(86400, 5)
  expect(ticks.length).toBeLessThanOrEqual(1001)
  expect(ticks[1] % 5).toBe(0)
})

it('labels ticks in seconds, then minutes', () => {
  expect(formatTick(0)).toBe('0s')
  expect(formatTick(59)).toBe('59s')
  expect(formatTick(65)).toBe('1:05')
  expect(formatTick(3600)).toBe('60:00')
})

it('uses frame ticks and labels at the highest zoom', () => {
  expect(rulerStepForZoom(720, 30)).toBeCloseTo(1 / 30, 8)
  expect(formatTick(1 / 30, 30)).toBe('1f')
  const ticks = rulerTicks(1, 1 / 30)
  expect(ticks[1] - ticks[0]).toBeCloseTo(1 / 30, 8)
  expect(ticks.length).toBeGreaterThan(30)
})
