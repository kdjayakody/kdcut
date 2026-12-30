import { expect, type Page } from '@playwright/test'
import { previewUrl } from './urls'

export async function openApp(page: Page): Promise<void> {
  await page.goto(previewUrl)
  const recovery = page.getByTestId('recovery-dialog')
  if (await recovery.isVisible().catch(() => false)) {
    await recovery.getByRole('button').first().click()
  }
  await expect(page.getByRole('heading', { name: 'KDCut' })).toBeVisible()
}
