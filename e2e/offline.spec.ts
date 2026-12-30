import { expect, test } from '@playwright/test'
import { resolve } from 'node:path'
import { openApp } from './helpers'

test('scripted session makes no third-party requests and reports no CSP violations', async ({ page }) => {
  const foreign: string[] = []
  const csp: string[] = []
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol === 'blob:' || url.protocol === 'data:') return
    if (url.hostname !== '127.0.0.1' && url.hostname !== 'localhost') {
      foreign.push(request.url())
    }
  })
  page.on('console', (message) => {
    if (/content security policy|csp/i.test(message.text())) csp.push(message.text())
  })

  await openApp(page)
  await page.getByTestId('empty-load-sample').click()
  await expect(page.getByTestId('preview-canvas')).toBeVisible({ timeout: 30_000 })
  await page.locator('.clip').first().click()
  await page.getByTestId('split-clip').click()
  await page.getByTestId('play-pause').click()
  await page.waitForTimeout(400)
  await page.getByTestId('play-pause').click()

  const downloadPromise = page.waitForEvent('download')
  await page.getByTestId('export-button').click()
  await page.getByTestId('export-frame-png-option').click()
  await downloadPromise

  await page.locator('input[name="import-files"]').first().setInputFiles(resolve('e2e/fixtures/solid-blue.png'))
  await expect(page.getByRole('button', { name: 'Add solid-blue.png to timeline' })).toBeVisible({ timeout: 20_000 })

  expect(foreign, foreign.join('\n')).toEqual([])
  expect(csp, csp.join('\n')).toEqual([])
})
