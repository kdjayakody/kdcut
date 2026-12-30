import { expect, test } from '@playwright/test'
import { openApp } from './helpers'

test('theme choice is remembered and does not change layout size', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await openApp(page)
  const header = page.locator('.header')
  const before = await header.boundingBox()
  await page.getByTestId('theme-choice').selectOption('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  const light = await header.boundingBox()
  await page.getByTestId('theme-choice').selectOption('contrast')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast')
  const contrast = await header.boundingBox()
  expect(light?.height).toBe(before?.height)
  expect(contrast?.height).toBe(before?.height)
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'contrast')
  await expect(page.getByTestId('theme-choice')).toHaveValue('contrast')
})
