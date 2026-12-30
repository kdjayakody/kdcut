import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import { openApp } from './helpers'

const fixtures = resolve('e2e/fixtures')

test.describe('core editing', () => {
  test('loads the sample project, splits, undoes, restores and exports', async ({ page }) => {
    await openApp(page)
    await page.getByTestId('empty-load-sample').click()
    await expect(page.getByTestId('preview-canvas')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.clip')).toHaveCount(3)

    await page.locator('.clip').first().click()
    await page.getByLabel('Scrub playhead').fill('1')
    await page.getByTestId('split-clip').click()
    await expect(page.locator('.clip')).toHaveCount(4)

    await page.getByTestId('undo-button').click()
    await expect(page.locator('.clip')).toHaveCount(3)

    await page.reload()
    await expect(page.locator('.clip')).toHaveCount(3, { timeout: 20_000 })

    const downloadPromise = page.waitForEvent('download')
    await page.getByTestId('export-button').click()
    await page.getByTestId('export-video-option').click()
    await page.getByTestId('export-dialog-submit').click()
    const download = await downloadPromise
    const file = await download.path()
    expect(file).toBeTruthy()
    expect(statSync(file!).size).toBeGreaterThan(0)
  })

  test('imports generated media, trims a clip and keeps the edit after reload', async ({ page }) => {
    await openApp(page)
    await page.locator('input[name="import-files"]').first().setInputFiles([
      resolve(fixtures, 'solid-red.png'),
      resolve(fixtures, 'tone.wav'),
      resolve(fixtures, 'sample.webm'),
    ])
    await expect(page.getByRole('button', { name: 'Add solid-red.png to timeline' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Add solid-red.png to timeline' }).click()
    await expect(page.locator('.clip').first()).toBeVisible()
    await page.locator('.clip').first().click()
    await page.locator('#trim-in').fill('0.5')
    await page.locator('#trim-in').blur()
    await expect(page.locator('#trim-in')).toHaveValue('0.500')
    await page.reload()
    await expect(page.locator('.clip').first()).toBeVisible({ timeout: 20_000 })
    await page.locator('.clip').first().click()
    await expect(page.locator('#trim-in')).toHaveValue('0.500')
  })

  test('loads offline after the service worker is installed', async ({ page, context }) => {
    await openApp(page)
    await page.evaluate(async () => {
      await navigator.serviceWorker.ready
    })
    await page.reload()
    await expect(page.getByRole('heading', { name: 'KDCut' })).toBeVisible()
    await context.setOffline(true)
    await page.reload()
    await expect(page.getByRole('heading', { name: 'KDCut' })).toBeVisible()
    await expect(page.getByTestId('empty-load-sample')).toBeVisible()
    await context.setOffline(false)
  })
})
