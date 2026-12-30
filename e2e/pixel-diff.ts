import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { Page } from '@playwright/test'

export interface PixelDiffResult {
  mismatched: number
  total: number
  maxDelta: number
}

export async function comparePngDataUrls(
  page: Page,
  actual: string,
  expected: string,
  tolerance = 8,
): Promise<PixelDiffResult> {
  return page.evaluate(
    async ({ actual, expected, tolerance }) => {
      async function load(dataUrl: string): Promise<ImageData> {
        const image = new Image()
        image.src = dataUrl
        await image.decode()
        const canvas = document.createElement('canvas')
        canvas.width = image.width
        canvas.height = image.height
        const ctx = canvas.getContext('2d')
        if (!ctx) throw new Error('Canvas is not available')
        ctx.drawImage(image, 0, 0)
        return ctx.getImageData(0, 0, canvas.width, canvas.height)
      }
      const left = await load(actual)
      const right = await load(expected)
      if (left.width !== right.width || left.height !== right.height) {
        return { mismatched: left.data.length, total: left.data.length / 4, maxDelta: 255 }
      }
      let mismatched = 0
      let maxDelta = 0
      for (let i = 0; i < left.data.length; i += 4) {
        const delta = Math.max(
          Math.abs(left.data[i] - right.data[i]),
          Math.abs(left.data[i + 1] - right.data[i + 1]),
          Math.abs(left.data[i + 2] - right.data[i + 2]),
          Math.abs(left.data[i + 3] - right.data[i + 3]),
        )
        maxDelta = Math.max(maxDelta, delta)
        if (delta > tolerance) mismatched += 1
      }
      return { mismatched, total: left.width * left.height, maxDelta }
    },
    { actual, expected, tolerance },
  )
}

export async function writeDiffArtifact(
  page: Page,
  actual: string,
  expected: string,
  outPath: string,
): Promise<void> {
  const diffUrl = await page.evaluate(
    async ({ actual, expected }) => {
      async function load(dataUrl: string): Promise<HTMLImageElement> {
        const image = new Image()
        image.src = dataUrl
        await image.decode()
        return image
      }
      const left = await load(actual)
      const right = await load(expected)
      const canvas = document.createElement('canvas')
      canvas.width = left.width
      canvas.height = left.height
      const ctx = canvas.getContext('2d')
      if (!ctx) throw new Error('Canvas is not available')
      ctx.drawImage(left, 0, 0)
      const actualData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      ctx.drawImage(right, 0, 0)
      const expectedData = ctx.getImageData(0, 0, canvas.width, canvas.height)
      const diff = ctx.createImageData(canvas.width, canvas.height)
      for (let i = 0; i < actualData.data.length; i += 4) {
        const changed =
          actualData.data[i] !== expectedData.data[i] ||
          actualData.data[i + 1] !== expectedData.data[i + 1] ||
          actualData.data[i + 2] !== expectedData.data[i + 2]
        diff.data[i] = changed ? 255 : actualData.data[i]
        diff.data[i + 1] = changed ? 0 : actualData.data[i + 1]
        diff.data[i + 2] = changed ? 0 : actualData.data[i + 2]
        diff.data[i + 3] = 255
      }
      ctx.putImageData(diff, 0, 0)
      return canvas.toDataURL('image/png')
    },
    { actual, expected },
  )
  mkdirSync(dirname(outPath), { recursive: true })
  writeFileSync(outPath, Buffer.from(diffUrl.split(',')[1], 'base64'))
}

export function dataUrlToBuffer(dataUrl: string): Buffer {
  return Buffer.from(dataUrl.split(',')[1], 'base64')
}
