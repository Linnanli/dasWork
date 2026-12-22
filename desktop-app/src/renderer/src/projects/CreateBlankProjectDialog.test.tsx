// @vitest-environment jsdom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CreateBlankProjectDialog } from './CreateBlankProjectDialog'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

describe('CreateBlankProjectDialog', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it('focuses an empty project name and labels creation explicitly', async () => {
    await act(async () => {
      root.render(<CreateBlankProjectDialog open onCreate={vi.fn()} onOpenChange={vi.fn()} />)
      await Promise.resolve()
    })

    const input = document.querySelector<HTMLInputElement>('[data-slot="blank-project-name-input"]')

    expect(document.body.textContent).toContain('创建项目')
    expect(input?.placeholder).toBe('项目名称')
    expect(input?.value).toBe('')
    expect(input?.className).toContain('bg-transparent')
    expect(document.activeElement).toBe(input)
    expect(input?.selectionStart).toBe(0)
    expect(input?.selectionEnd).toBe(0)
    expect(
      document.querySelector('[data-slot="create-blank-project-dialog"]')?.className
    ).toContain('bg-popover/90')
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.textContent).toBe(
      '创建项目'
    )
  })

  it('trims the project name and closes after creation succeeds', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    const onOpenChange = vi.fn()

    act(() => {
      root.render(<CreateBlankProjectDialog open onCreate={onCreate} onOpenChange={onOpenChange} />)
    })

    const input = document.querySelector<HTMLInputElement>('[data-slot="blank-project-name-input"]')
    act(() => {
      if (input) setInputValue(input, '  Demo Project  ')
    })
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await Promise.resolve()
    })

    expect(onCreate).toHaveBeenCalledWith('Demo Project', expect.any(String), {
      sourceRoots: [],
      defaultCwd: ''
    })
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows a validation error without calling the desktop API for a blank name', async () => {
    const onCreate = vi.fn()

    act(() => {
      root.render(<CreateBlankProjectDialog open onCreate={onCreate} onOpenChange={vi.fn()} />)
    })
    const input = document.querySelector<HTMLInputElement>('[data-slot="blank-project-name-input"]')
    act(() => {
      if (input) setInputValue(input, '   ')
    })
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await Promise.resolve()
    })

    expect(onCreate).not.toHaveBeenCalled()
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('请输入项目名称')
  })

  it('keeps the dialog open and displays API errors', async () => {
    const onCreate = vi.fn().mockRejectedValue(new Error('无法创建目录'))
    const onOpenChange = vi.fn()

    act(() => {
      root.render(<CreateBlankProjectDialog open onCreate={onCreate} onOpenChange={onOpenChange} />)
    })

    const input = document.querySelector<HTMLInputElement>('[data-slot="blank-project-name-input"]')
    act(() => {
      if (input) setInputValue(input, 'Demo')
    })
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await Promise.resolve()
    })

    expect(onOpenChange).not.toHaveBeenCalledWith(false)
    expect(document.querySelector('[role="alert"]')?.textContent).toContain('无法创建目录')
  })

  it('reuses the same operation id when a failed creation is retried', async () => {
    const onCreate = vi
      .fn()
      .mockRejectedValueOnce(new Error('状态保存失败'))
      .mockResolvedValueOnce(undefined)

    act(() => {
      root.render(<CreateBlankProjectDialog open onCreate={onCreate} onOpenChange={vi.fn()} />)
    })

    act(() =>
      setInputValue(
        document.querySelector<HTMLInputElement>('[data-slot="blank-project-name-input"]')!,
        'Retry'
      )
    )
    await act(async () => {
      document.querySelector<HTMLButtonElement>('button[type="submit"]')?.click()
      await Promise.resolve()
    })
    await act(async () => {
      document
        .querySelector<HTMLButtonElement>('button[type="submit"]')
        ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      await Promise.resolve()
    })

    expect(onCreate).toHaveBeenCalledTimes(2)
    expect(onCreate.mock.calls[0]?.[1]).toBe(onCreate.mock.calls[1]?.[1])
  })

  it('deduplicates selected folders, falls back when removing the default, and saves only once', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined)
    const onOpenChange = vi.fn()
    const add = vi.fn().mockResolvedValue(['/repos/first', '/repos/second', '/repos/first'])
    act(() => {
      root.render(
        <CreateBlankProjectDialog
          open
          onCreate={onCreate}
          onOpenChange={onOpenChange}
          onPickSources={add}
        />
      )
    })
    await act(async () => {
      Array.from(document.querySelectorAll('button'))
        .find((button) => button.getAttribute('aria-label') === '添加文件夹')
        ?.click()
    })
    expect(document.querySelectorAll('li')).toHaveLength(2)
    expect(onCreate).not.toHaveBeenCalled()
    act(() => {
      document.querySelector<HTMLButtonElement>('[aria-label="移除来源 first"]')?.click()
    })
    expect(
      document.querySelector('[aria-label="默认工作目录 second"]')?.getAttribute('aria-pressed')
    ).toBe('true')
    const submit = document.querySelector<HTMLButtonElement>('button[type="submit"]')
    await act(async () => {
      submit?.click()
      submit?.click()
    })
    expect(onCreate).toHaveBeenCalledExactlyOnceWith('first', expect.any(String), {
      sourceRoots: ['/repos/second'],
      defaultCwd: '/repos/second'
    })
    expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('does not convert an existing project into a blank one after removing its last folder', async () => {
    const onCreate = vi.fn()
    const onOpenChange = vi.fn()
    act(() => {
      root.render(
        <CreateBlankProjectDialog
          open
          initial={{ name: 'Existing', sourceRoots: ['/repos/one'], defaultCwd: '/repos/one' }}
          onCreate={onCreate}
          onOpenChange={onOpenChange}
          onPickSources={vi.fn()}
        />
      )
    })
    act(() => {
      document.querySelector<HTMLButtonElement>('[aria-label="移除来源 one"]')?.click()
    })
    expect(document.querySelector<HTMLButtonElement>('button[type="submit"]')?.disabled).toBe(true)
    expect(document.body.textContent).toContain('请至少保留一个来源文件夹')
    expect(onCreate).not.toHaveBeenCalled()
  })
})

function setInputValue(input: HTMLInputElement, value: string): void {
  const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  valueSetter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
}
