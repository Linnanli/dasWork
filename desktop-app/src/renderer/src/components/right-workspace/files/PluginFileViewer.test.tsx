// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PluginEntry } from '../../../../../shared/pluginPages'
import { usePluginFileViewer, type FileViewerSelection } from './PluginFileViewer'

vi.mock('../../plugin-pages/PluginPages', () => ({
  PluginPanel: ({ reference, onUnavailable }: { reference: unknown; onUnavailable(): void }) => (
    <button type="button" data-ref={JSON.stringify(reference)} onClick={onUnavailable}>
      Cancel
    </button>
  )
}))

globalThis.IS_REACT_ACT_ENVIRONMENT = true

function Preview({
  path,
  thread,
  builtin
}: {
  path: string
  thread?: string
  builtin?: boolean
}): React.JSX.Element {
  const [runtime, onRuntimeChange] = useState<FileViewerSelection>()
  const { menu, panel } = usePluginFileViewer({
    threadId: thread,
    relativePath: path,
    preferBuiltIn: !!builtin,
    runtime,
    onRuntimeChange
  })
  return (
    <>
      {menu}
      {panel}
    </>
  )
}

describe('plugin file viewer selection', () => {
  const entries: PluginEntry[] = [
    { id: 'general', title: 'Compressed', extensions: ['gz'] },
    { id: 'specific', title: 'Archive', extensions: ['tar.gz'] }
  ]
  const list = vi.fn(async () => entries)
  const unsubscribe = vi.fn()
  let refresh: () => void
  let node: HTMLDivElement
  let root: Root

  beforeEach(() => {
    list.mockReset()
    unsubscribe.mockClear()
    vi.stubGlobal('desktopApp', {
      pluginPages: {
        list,
        onInvalidate: (callback: () => void) => {
          refresh = callback
          return unsubscribe
        }
      }
    })
    node = document.createElement('div')
    document.body.appendChild(node)
    root = createRoot(node)
  })
  afterEach(() => {
    act(() => root.unmount())
    node.remove()
    window.localStorage.clear()
    vi.unstubAllGlobals()
  })

  it('prefers the longest matching suffix, scopes a cancellation to one file and uses the same catalog', async () => {
    await act(() => root.render(<Preview thread="t" path="src/test.TAR.GZ" />))
    expect(list).toHaveBeenCalledWith({ threadId: 't', kind: 'file' })
    expect(node.querySelector('[data-ref]')?.getAttribute('data-ref')).toEqual(
      JSON.stringify({ kind: 'file', id: 'specific', relativePath: 'src/test.TAR.GZ' })
    )
    await act(() => node.querySelector<HTMLButtonElement>('[data-ref]')?.click())
    expect(node.textContent).toBe('内置查看器')
    await act(() => root.render(<Preview thread="t" path="other.gz" />))
    expect(node.textContent).toContain('Compressed')
    await act(() => root.render(<Preview thread="t" path="folder.tar.gz/unrelated" />))
    expect(node.textContent).toBe('')
    expect(list).toHaveBeenCalledTimes(1)
  })

  it('respects built-in previews and the saved viewer without reusing obsolete plugin ids', async () => {
    await act(() => root.render(<Preview thread="t" path="known.tar.gz" builtin />))
    expect(node.textContent).toBe('内置查看器')
    window.localStorage.setItem('plugin-file-viewer:local:tar.gz', 'general')
    await act(() => root.render(<Preview thread="t" path="another.tar.gz" builtin />))
    expect(node.textContent).toContain('Compressed')
    list.mockResolvedValueOnce([entries[1]])
    await act(() => refresh())
    expect(node.textContent).toBe('内置查看器')
    window.localStorage.setItem('plugin-file-viewer:local:tar.gz', 'default')
    await act(() => root.render(<Preview thread="t" path="last.tar.gz" />))
    expect(node.textContent).toBe('内置查看器')
    list.mockRejectedValueOnce(new Error('offline'))
    await act(() => refresh())
    expect(node.textContent).toBe('')
  })

  it('looks up compound suffix preferences before any inherited shorter default', async () => {
    list.mockResolvedValueOnce([{ id: 'archive', title: 'Archive', extensions: ['tar.gz', 'gz'] }])
    window.localStorage.setItem('plugin-file-viewer:local:gz', 'default')
    await act(() => root.render(<Preview thread="t" path="src/archive.tar.gz" />))
    expect(node.textContent).toBe('内置查看器')
    window.localStorage.setItem('plugin-file-viewer:local:tar.gz', 'archive')
    await act(() => root.render(<Preview thread="t" path="src/other.TAR.GZ" />))
    expect(node.textContent).toContain('Archive')
  })

  it('ignores stale responses after a conversation switch and skips unrelated entries', async () => {
    await act(() => root.render(<Preview path="a.gz" />))
    await act(() => root.render(<Preview path="" thread="t" />))
    expect(list).not.toHaveBeenCalled()
    let resolve!: (value: PluginEntry[]) => void
    list
      .mockReturnValueOnce(
        new Promise((done) => {
          resolve = done
        })
      )
      .mockResolvedValueOnce([])
    await act(() => root.render(<Preview thread="a" path="a.gz" />))
    await act(() => root.render(<Preview thread="b" path="a.gz" />))
    expect(unsubscribe).toHaveBeenCalledTimes(1)
    await act(() => resolve(entries))
    expect(node.textContent).toBe('')
  })
})
