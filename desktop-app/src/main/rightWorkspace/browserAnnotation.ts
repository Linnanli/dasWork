import { randomUUID } from 'node:crypto'
import type { WebContents } from 'electron'
import type { BrowserSelection } from '../../shared/browserWorkspaceApi'
import { BrowserOperationError, BrowserPage, browserOperation } from '../../../vendors/browser-use'

// This world only retains the picked DOM node (or page rectangle) for the
// current document. Neither the model nor the renderer supplies JavaScript.
const world = 1012
// Keep a bounded set of reveal callbacks in the isolated world until navigation.
// Only identifiers generated in Main are embedded in the picker.
export const maxBrowserSelections = 32
const picker = (id: string): string => `new Promise(resolve => {
  globalThis.cancelPick?.()
  const layer = document.createElement('div')
  layer.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;cursor:crosshair;background:#3177ef0a;touch-action:none;'
  const box = document.createElement('div')
  box.style.cssText = 'all:initial;position:fixed;pointer-events:none;box-shadow:0 0 0 2px #3177ef;background:#3177ef20;border-radius:3px;'
  layer.append(box)
  document.documentElement.append(layer)
  const draw = r => Object.assign(box.style, {
    left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'
  })
  let start
  const pick = e => {
    const {clientX:x,clientY:y} = e
    if (start && Math.max(Math.abs(x-start.x),Math.abs(y-start.y)) > 5)
      return {rect:{left:Math.min(start.x,x), top:Math.min(start.y,y),
        width:Math.abs(start.x-x),height:Math.abs(start.y-y)}}
    layer.style.pointerEvents='none'
    const node = document.elementFromPoint(x,y)
    layer.style.pointerEvents='auto'
    if (!node || node.closest('input[type=password],input[type=file],[autocomplete~=one-time-code]')) return
    return {node,rect:node.getBoundingClientRect()}
  }
  const finish = value => {
    clearTimeout(timer)
    layer.remove()
    window.removeEventListener('keydown', key, true)
    delete globalThis.cancelPick
    resolve(value)
  }
  const cancel = globalThis.cancelPick = () => finish(null)
  const timer = setTimeout(cancel,30000)
  const key = e => { if(e.key==='Escape') cancel() }
  window.addEventListener('keydown',key,true)
  layer.onpointerdown = e => {
    if (!e.isTrusted || e.button!==0) return
    start = {x:e.clientX,y:e.clientY}
    layer.setPointerCapture(e.pointerId)
  }
  layer.onpointermove = e => { const p=pick(e); if (p) draw(p.rect) }
  layer.onclick = e => {
    e.preventDefault()
    e.stopPropagation()
    if (!e.isTrusted || !start) return
    const p = pick(e)
    if (!p) return cancel()
    const {node,rect} = p
    const x = rect.left+scrollX, y = rect.top+scrollY
    const kind = node ? node.localName : '区域'
    const label = kind + ' (' + [x,y,rect.width,rect.height].map(Math.round).join(', ') + ')'
    const picks = globalThis.dasworkPicks ??= new Map()
    if (picks.size >= ${maxBrowserSelections}) picks.delete(picks.keys().next().value)
    picks.set(${JSON.stringify(id)}, (clip = false) => {
      if (node && (!node.isConnected || !node.checkVisibility())) return false
      if (clip) {
        const r = node ? node.getBoundingClientRect() : {...rect,left:x-scrollX,top:y-scrollY}
        if (r.left < 0 || r.top < 0 || r.left+r.width > innerWidth || r.top+r.height > innerHeight)
          return false
        return {x:Math.floor(r.left+scrollX),y:Math.floor(r.top+scrollY),
          width:Math.ceil(r.width),height:Math.ceil(r.height)}
      }
      if (node) node.scrollIntoView({block:'center',behavior:'instant'})
      else window.scrollTo({left:x-innerWidth/2,top:y-innerHeight/2,behavior:'instant'})
      draw(node ? node.getBoundingClientRect() : {...rect,left:x-scrollX,top:y-scrollY})
      box.style.zIndex='2147483647'
      document.documentElement.append(box)
      setTimeout(() => box.remove(),2000)
      return true
    })
    finish({label,dragged:!node})
  }
})`

export function cancelBrowserSelection(contents: WebContents): void {
  if (!contents.isDestroyed())
    void contents
      .executeJavaScriptInIsolatedWorld(world, [{ code: 'globalThis.cancelPick?.()' }])
      .catch(() => {
        if (!contents.isDestroyed()) console.warn('browser_annotation: cancel_failed')
      })
}

export async function pickBrowserSelection(
  contents: WebContents
): Promise<(BrowserSelection & { dragged: boolean }) | undefined> {
  const id = randomUUID()
  const pick = await contents.executeJavaScriptInIsolatedWorld(world, [{ code: picker(id) }])
  const label: unknown = pick?.label
  if (typeof label !== 'string' || !label || label.length > 256) return
  return { id, label, dragged: pick.dragged === true }
}

export async function reopenBrowserSelection(contents: WebContents, id: string): Promise<void> {
  if (
    (await contents.executeJavaScriptInIsolatedWorld(world, [
      { code: `globalThis.dasworkPicks?.get(${JSON.stringify(id)})?.()` }
    ])) !== true
  )
    throw new Error('原选区已失效，请重新选择。')
}

// Capture only the trusted pick, never a rectangle or image from IPC. Reuse
// BrowserPage's protected-field and frame checks before taking any pixels.
export async function captureBrowserSelection(
  current: () => WebContents,
  id: string
): Promise<Pick<BrowserSelection, 'previewUrl' | 'previewError'>> {
  const bounds = async (): Promise<unknown> =>
    current().executeJavaScriptInIsolatedWorld(world, [
      { code: `globalThis.dasworkPicks?.get(${JSON.stringify(id)})?.(true)` }
    ])
  try {
    const clip = await bounds()
    if (!clip) return { previewError: 'stale' }
    const request = browserOperation.parse({ action: 'screenshot', clip })
    const result = await new BrowserPage(current).execute(request, AbortSignal.timeout(3000), id)
    // Limit memory per document. The pick map already evicts old entries.
    if (typeof result === 'string') return { previewError: 'unavailable' }
    if (result.imageUrl.length > 512 * 1024) return { previewError: 'large' }
    if (JSON.stringify(clip) !== JSON.stringify(await bounds())) return { previewError: 'stale' }
    return { previewUrl: result.imageUrl }
  } catch (error) {
    // Never send a debugger exception or page text to the editor. The caller
    // rechecks ownership before offering a text-only selection.
    return {
      previewError:
        error instanceof BrowserOperationError && error.message.startsWith('user_required')
          ? 'protected'
          : 'unavailable'
    }
  }
}
