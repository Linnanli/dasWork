import { nativeImage, type NativeImage, type WebContents } from 'electron'
import type { FrameRoute } from './frameRoute'
import { BrowserOperationError } from './operation'
import { checkCaptureRoots } from './componentBoundary'
import { elementOperation, type Rect, type PointAnnotation } from './element'

export type PageImage = { imageUrl: string }

// Run only in our isolated world. Browser asset reads share the same policy.
export const safeForCapture =
  '(' + elementOperation.toString() + ').call(window,{action:"capture"})'

// Mark a copy of the captured pixels. No overlay, DOM changes or image data
// pass through the web page. Scale from CSS coordinates to the chosen bitmap.
function annotate(image: NativeImage, { point, boxes, viewport }: PointAnnotation): NativeImage {
  const scaleFactor = image.getScaleFactors()[0] ?? 1
  const { width, height } = image.getSize(scaleFactor)
  const bitmap = image.toBitmap({ scaleFactor })
  if (bitmap.length !== width * height * 4 || !viewport.width || !viewport.height)
    throw new BrowserOperationError('capture_unavailable: cannot map viewport coordinates.')
  const sx = (x: number): number => Math.round((x * width) / viewport.width)
  const sy = (y: number): number => Math.round((y * height) / viewport.height)
  const blue = Buffer.from([250, 112, 30, 255])
  const red = Buffer.from([35, 39, 238, 255])
  const paint = (x: number, y: number, w: number, h: number, color: Buffer): void => {
    const left = Math.max(0, x)
    const right = Math.min(width, x + w)
    if (left >= right) return
    for (let row = Math.max(0, y); row < Math.min(height, y + h); row++)
      bitmap.fill(color, 4 * (row * width + left), 4 * (row * width + right))
  }
  for (const box of boxes) {
    const x = sx(box.x),
      y = sy(box.y),
      w = sx(box.width),
      h = sy(box.height)
    paint(x, y, w, 2, blue)
    paint(x, y + h - 2, w, 2, blue)
    paint(x, y, 2, h, blue)
    paint(x + w - 2, y, 2, h, blue)
  }
  const x = sx(point.x),
    y = sy(point.y)
  paint(x - 10, y - 2, 21, 5, red)
  paint(x - 2, y - 10, 5, 21, red)
  return nativeImage.createFromBitmap(bitmap, { width, height })
}

// Adapted from gui-plugins/browser/{agent-rendering,capture,chromium}.ts.
// Wake the existing surface only for capture. A hidden window without a first
// frame may never paint on macOS. Never return an earlier frame or show the app.
export async function captureViewport(
  contents: WebContents,
  signal: AbortSignal,
  check: () => void,
  executionContextId: number,
  region?: Rect | 'page' | PointAnnotation,
  route?: FrameRoute
): Promise<PageImage> {
  const throttle = contents.getBackgroundThrottling()
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(2500)])
  let checkpoint = 'paint'
  const capture = async (): Promise<PageImage> => {
    contents.setBackgroundThrottling(false)
    contents.invalidate()
    const { result } = await contents.debugger.sendCommand('Runtime.evaluate', {
      contextId: executionContextId,
      awaitPromise: true,
      returnByValue: true,
      expression:
        'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() =>' +
        'resolve(' +
        (route ? 'true' : safeForCapture) +
        '))))'
    })
    check()
    deadline.throwIfAborted()
    checkpoint = 'component checks'
    if (result.value !== true || (route && !(await route.safeToCapture())))
      throw new BrowserOperationError('user_required: cannot capture login or payment controls.')
    if (!route)
      await checkCaptureRoots(async (method, params) => {
        check()
        deadline.throwIfAborted()
        return contents.debugger.sendCommand(method, params)
      }, executionContextId)
    check()
    deadline.throwIfAborted()
    if (region && (region === 'page' || !('point' in region))) {
      checkpoint = 'layout'
      const { cssContentSize: size, cssVisualViewport } =
        await contents.debugger.sendCommand('Page.getLayoutMetrics')
      check()
      deadline.throwIfAborted()
      const clip =
        region === 'page' ? { x: 0, y: 0, width: size.width, height: size.height } : region
      if (
        clip.x < 0 ||
        clip.y < 0 ||
        clip.width < 1 ||
        clip.height < 1 ||
        clip.x + clip.width > Math.ceil(size.width) + 1 ||
        clip.y + clip.height > Math.ceil(size.height) + 1 ||
        Math.max(clip.width, clip.height) > 32768
      )
        throw new BrowserOperationError('capture_unavailable: use a smaller clip inside the page.')
      // The DOM and cssContentSize are CSS pixels. CDP expects a viewport
      // in device-independent pixels and applies the display scale itself.
      const zoom = cssVisualViewport?.zoom ?? 1
      const width = clip.width * zoom
      const height = clip.height * zoom
      if (!Number.isFinite(zoom) || Math.min(width, height) < 1 || Math.max(width, height) > 32768)
        throw new BrowserOperationError('capture_unavailable: cannot map the zoomed clip.')
      const scale = Math.min(1, 1600 / width, 1600 / height)
      checkpoint = 'clip'
      const { data } = await contents.debugger.sendCommand('Page.captureScreenshot', {
        format: 'jpeg',
        quality: 82,
        fromSurface: true,
        captureBeyondViewport: true,
        clip: { x: clip.x * zoom, y: clip.y * zoom, width, height, scale }
      })
      check()
      deadline.throwIfAborted()
      if (!data || data.length > (4 * 1024 * 1024 * 4) / 3)
        throw new BrowserOperationError('capture_unavailable: invalid image size.')
      return { imageUrl: 'data:image/jpeg;base64,' + data }
    }
    checkpoint = 'viewport'
    const image = await contents.capturePage(undefined, { stayAwake: true, stayHidden: false })
    check()
    deadline.throwIfAborted()
    const { width, height } = image.getSize()
    if (width < 4 || height < 4)
      throw new BrowserOperationError('capture_unavailable: restore the original tab.')
    const scale = Math.min(1, 1600 / width, 1600 / height)
    const output =
      scale < 1 ? image.resize({ width: Math.max(1, Math.round(width * scale)) }) : image
    const bytes = (region ? annotate(output, region) : output).toJPEG(82)
    if (!bytes.length || bytes.length > 4 * 1024 * 1024)
      throw new BrowserOperationError('capture_unavailable: invalid image size.')
    return { imageUrl: 'data:image/jpeg;base64,' + bytes.toString('base64') }
  }
  try {
    check()
    return await Promise.race([
      capture(),
      new Promise<never>((_, reject) => {
        deadline.addEventListener(
          'abort',
          () =>
            reject(
              new BrowserOperationError(
                'capture_unavailable: no fresh frame at ' +
                  checkpoint +
                  '. Restore the original window. Do not repeat edits.'
              )
            ),
          { once: true }
        )
      })
    ])
  } finally {
    if (!contents.isDestroyed()) contents.setBackgroundThrottling(throttle)
  }
}
