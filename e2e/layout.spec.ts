import { expect, test } from '@playwright/test'
import { openApp } from './helpers'

const sizes = [
  { name: 'desktop', width: 1280, height: 800 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'phone', width: 390, height: 844 },
]

for (const size of sizes) {
  test(`${size.name} layout stays usable`, async ({ page }) => {
    await page.setViewportSize({ width: size.width, height: size.height })
    await openApp(page)
    await expect(page.getByRole('heading', { name: 'KDCut' })).toBeVisible()
    await expect(page.getByTestId('theme-choice')).toBeVisible()
    await expect(page.getByTestId('export-button')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
    expect(overflow).toBe(false)
    await page.getByTestId('empty-load-sample').click()
    await expect(page.getByTestId('preview-canvas')).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('.clip').first()).toBeVisible()
  })
}
