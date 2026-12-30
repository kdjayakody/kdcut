import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { comparePngDataUrls, dataUrlToBuffer, writeDiffArtifact } from './pixel-diff'
import { goldenUrl } from './urls'
const scenes = ['solid', 'transform', 'text', 'fade', 'overlap'] as const
const refDir = resolve('e2e/golden-refs')
const diffDir = resolve('test-results/golden-diffs')

test.describe('golden frames', () => {
  test.beforeAll(() => {
    mkdirSync(refDir, { recursive: true })
    mkdirSync(diffDir, { recursive: true })
  })

  for (const scene of scenes) {
    test(`${scene} preview matches the stored reference and export`, async ({ page }) => {
      await page.goto(goldenUrl)
      await page.waitForFunction(() => typeof window.renderGoldenPreview === 'function')
      const preview = await page.evaluate((name) => window.renderGoldenPreview(name), scene)
      const exported = await page.evaluate((name) => window.renderGoldenExport(name), scene)
      const previewVsExport = await comparePngDataUrls(page, preview, exported, 12)
      expect(previewVsExport.mismatched, `${scene} preview/export mismatch`).toBeLessThan(40)

      const refPath = resolve(refDir, `${scene}.png`)
      if (process.env.UPDATE_GOLDEN === '1') {
        writeFileSync(refPath, dataUrlToBuffer(preview))
      }
      expect(existsSync(refPath), `Missing golden reference ${refPath}`).toBe(true)
      const expected = `data:image/png;base64,${readFileSync(refPath).toString('base64')}`
      const diff = await comparePngDataUrls(page, preview, expected, 8)
      if (diff.mismatched > 20) {
        await writeDiffArtifact(page, preview, expected, resolve(diffDir, `${scene}.png`))
      }
      expect(diff.mismatched, `${scene} drifted from the reference`).toBeLessThanOrEqual(20)
    })
  }

  test('a one-pixel text shift fails the comparison', async ({ page }) => {
    await page.goto(goldenUrl)
    await page.waitForFunction(() => typeof window.renderGoldenPreview === 'function')
    const original = await page.evaluate(() => window.renderGoldenPreview('text', 0))
    const shifted = await page.evaluate(() => window.renderGoldenPreview('text', 1))
    const diff = await comparePngDataUrls(page, original, shifted, 8)
    expect(diff.mismatched).toBeGreaterThan(20)
  })
})

declare global {
  interface Window {
    renderGoldenPreview: (name: (typeof scenes)[number], textShift?: number) => Promise<string>
    renderGoldenExport: (name: (typeof scenes)[number]) => Promise<string>
  }
}
