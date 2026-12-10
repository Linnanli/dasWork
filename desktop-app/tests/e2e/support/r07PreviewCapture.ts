import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { expect, type Locator, type Page } from '@playwright/test'
import { createCanvas, loadImage } from '@napi-rs/canvas'

import {
  measureR07RenderedSlide,
  type R07ChartLabelRegions,
  type R07SlideMetrics
} from './r07RenderMetrics'

export type R07CapturedSlide = R07SlideMetrics & {
  file: string
  sha256: string
}

export async function captureR07PreviewSlides(input: {
  page: Page
  outputDirectory: string
  chartLabels?: Record<keyof R07ChartLabelRegions, string>
}): Promise<R07CapturedSlide[]> {
  const rightPanel = input.page.locator('[data-slot="right-workspace-shell"]')
  const frame = rightPanel.locator('iframe.presentation-html-frame').contentFrame()
  const nextSlide = rightPanel.getByRole('button', { name: '下一页', exact: true })
  const captures: { file: string; png: Buffer; chartRegions?: R07ChartLabelRegions }[] = []
  for (let index = 0; index < 6; index += 1) {
    await expect(rightPanel.locator('[data-slot="presentation-panel"]')).toContainText(
      `${index + 1} / 6`
    )
    await expect(frame.locator('body')).toHaveAttribute('data-preview-ready', 'true', {
      timeout: 120_000
    })
    await expect(frame.locator('.main > .slide-container:visible')).toHaveCount(1)
    const slide = frame.locator('.main > .slide-container:visible .slide-wrapper > .slide')
    await expect(slide).toBeVisible()
    const chartRegions =
      index === 4 && input.chartLabels
        ? await locateChartLabels(slide, input.chartLabels)
        : undefined
    const png = await slide.screenshot({ animations: 'disabled', scale: 'css' })
    const file = `slide-${String(index + 1).padStart(2, '0')}.png`
    captures.push({ file, png, chartRegions })
    if (index < 5) await nextSlide.click()
  }
  // The destination can be inside the watched workspace. Writing while
  // navigating would refresh the artifact panel and reset its current page.
  await mkdir(input.outputDirectory, { recursive: true })
  return Promise.all(
    captures.map(async ({ file, png, chartRegions }) => {
      const path = join(input.outputDirectory, file)
      await writeFile(path, png, { mode: 0o600 })
      return {
        file,
        ...(await measureR07RenderedSlide(path, chartRegions)),
        sha256: createHash('sha256').update(png).digest('hex')
      }
    })
  )
}

async function locateChartLabels(
  slide: Locator,
  labels: Record<keyof R07ChartLabelRegions, string>
): Promise<R07ChartLabelRegions> {
  await slide.evaluate(async (node) => {
    await node.ownerDocument.fonts.ready
  })
  const slideBounds = await slide.boundingBox()
  if (!slideBounds) throw new Error('R07 chart slide has no rendered bounds.')
  const measureLabel = async (label: Locator): Promise<R07ChartLabelRegions['legend']> => {
    await expect(label).toBeVisible()
    const bounds = await label.boundingBox()
    if (!bounds) throw new Error('R07 chart label has no rendered bounds.')
    const x = bounds.x - slideBounds.x
    const y = bounds.y - slideBounds.y
    return [
      x / slideBounds.width,
      y / slideBounds.height,
      (x + bounds.width) / slideBounds.width,
      (y + bounds.height) / slideBounds.height
    ]
  }
  const [category1, category2, legend] = await Promise.all([
    measureLabel(slide.locator('svg').getByText(labels.category1, { exact: true })),
    measureLabel(slide.locator('svg').getByText(labels.category2, { exact: true })),
    measureLabel(slide.getByText(labels.legend, { exact: true }).and(slide.locator('span')))
  ])
  return { category1, category2, legend }
}

export async function writeR07ContactSheet(input: {
  slides: readonly R07CapturedSlide[]
  outputDirectory: string
  outputPath: string
}): Promise<void> {
  const thumbnailWidth = 320
  const thumbnailHeight = 180
  const padding = 12
  const labelHeight = 24
  const columns = 3
  const cellWidth = thumbnailWidth + padding * 2
  const cellHeight = thumbnailHeight + padding * 2 + labelHeight
  const canvas = createCanvas(
    cellWidth * columns,
    cellHeight * Math.ceil(input.slides.length / columns)
  )
  const context = canvas.getContext('2d')
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.font = '16px sans-serif'
  const images = await Promise.all(
    input.slides.map(async (slide) =>
      loadImage(await readFile(join(input.outputDirectory, slide.file)))
    )
  )
  images.forEach((image, index) => {
    const left = (index % columns) * cellWidth + padding
    const top = Math.floor(index / columns) * cellHeight + padding
    context.fillStyle = '#202124'
    context.fillText(`Slide ${index + 1}`, left, top + 16)
    context.drawImage(image, left, top + labelHeight, thumbnailWidth, thumbnailHeight)
  })
  await writeFile(input.outputPath, canvas.toBuffer('image/png'), { mode: 0o600 })
}
