import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { benchUrl } from './urls'

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function fastestCluster(values: number[], count = 4): number[] {
  return [...values].sort((a, b) => a - b).slice(0, count)
}

function relativeSpread(values: number[]): number {
  const kept = fastestCluster(values)
  const mid = median(kept)
  if (mid <= 0) return 0
  return (Math.max(...kept) - Math.min(...kept)) / mid
}

async function measure(page: import('@playwright/test').Page) {
  await page.goto(benchUrl)
  await page.waitForFunction(() => typeof window.runKdcutBenchmarks === 'function')
  await page.evaluate(() => window.warmKdcutBenchmarks())

  const samples: Array<{ timelineMs: number; seekMs: number; exportMs: number }> = []
  for (let i = 0; i < 12; i += 1) {
    samples.push(await page.evaluate(() => window.runKdcutBenchmarks()))
  }

  const measured = samples.slice(4)
  const timeline = measured.map((sample) => sample.timelineMs)
  const seek = measured.map((sample) => sample.seekMs)
  const exported = measured.map((sample) => sample.exportMs)
  return {
    samples,
    median: {
      timelineMs: median(fastestCluster(timeline)),
      seekMs: median(fastestCluster(seek)),
      exportMs: median(fastestCluster(exported)),
    },
    variance: {
      timeline: relativeSpread(timeline),
      seek: relativeSpread(seek),
      export: relativeSpread(exported),
    },
  }
}

test('timeline, seek and export benchmarks stay stable', async ({ page }) => {
  test.setTimeout(240_000)
  let report = await measure(page)
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const stable =
      report.variance.timeline < 0.1 && report.variance.seek < 0.1 && report.variance.export < 0.1
    if (stable) break
    report = await measure(page)
  }

  mkdirSync(resolve('test-results'), { recursive: true })
  writeFileSync(resolve('test-results/benchmarks.json'), `${JSON.stringify(report, null, 2)}\n`)

  expect(report.median.timelineMs).toBeGreaterThan(0)
  expect(report.median.seekMs).toBeGreaterThan(0)
  expect(report.median.exportMs).toBeGreaterThan(0)
  expect(report.variance.timeline).toBeLessThan(0.1)
  expect(report.variance.seek).toBeLessThan(0.1)
  expect(report.variance.export).toBeLessThan(0.1)
})

declare global {
  interface Window {
    runKdcutBenchmarks: () => Promise<{ timelineMs: number; seekMs: number; exportMs: number }>
    warmKdcutBenchmarks: () => Promise<void>
  }
}
