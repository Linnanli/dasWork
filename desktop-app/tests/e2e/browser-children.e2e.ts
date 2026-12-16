import { setTimeout as delay } from 'node:timers/promises'
import { test, expect, type ElectronApplication } from '@playwright/test'
import { closeApp, launchApp } from './support/app'
import { browserCall, browserLaunchOptions, openBrowserPair } from './support/browserFixture'
import { ensureLocalProjectSelected, sendComposerMessage } from './support/chatActions'
import {
  assistantMessageResponse,
  dynamicFunctionCallResponse,
  functionCallOutputText,
  startMockBackend,
  type ResponsesStepFactory
} from './support/mockBackend'

test.use({ trace: 'off', screenshot: 'off' })

for (const fork of ['none', 'all'] as const) {
  test('BROWSER-P2-02a independent child tabs and site consent, fork_turns=' + fork, async () => {
    let app: ElectronApplication | undefined
    let pair: Awaited<ReturnType<typeof openBrowserPair>> | undefined
    const threads = new Map<string, number>()
    const steps = [0, 0, 0]
    const outputs = new Map<string, string>()
    const visible = new Set<number>()
    const opened = Promise.withResolvers<void>()
    const ready = Promise.withResolvers<void>()
    let parentTab: string | undefined
    // Only the model HTTP boundary is scripted. Obtain all tab IDs from actual tool replies.
    const reply: ResponsesStepFactory = async (request) => {
      const thread = String(request.headers['thread-id'])
      if (!threads.has(thread)) threads.set(thread, threads.size)
      const agent = threads.get(thread)!
      const step = ++steps[agent]
      const body = JSON.parse(request.body)
      if (step === 1 && JSON.stringify(body.tools).includes('"browser_use"')) visible.add(agent)
      const id = agent + '-' + step
      const previous = agent + '-' + (step - 1)
      const value = functionCallOutputText(body, 'browser-' + previous) ?? ''
      if (value) outputs.set(previous, value)
      if (agent === 0) {
        if (step === 1) return browserCall(id, { action: 'selected' })
        if (step === 2) parentTab = value.match(/"tabId"\s*:\s*"([^"]+)"/)?.[1]
        if (step === 2 || step === 3)
          return dynamicFunctionCallResponse(
            'spawn-' + id,
            'spawn-' + id,
            'spawn_agent',
            { task_name: 'child' + step, message: 'Read the test page.', fork_turns: fork },
            { namespace: 'collaboration' }
          )
        if (step === 4) {
          await Promise.race([ready.promise, delay(7000, undefined, { ref: false })])
          return browserCall(id, { action: 'snapshot' })
        }
        return assistantMessageResponse('done-' + id, 'msg-' + id, '父页已核对')
      }
      if (step === 1)
        return browserCall(id, {
          action: 'new',
          url: new URL(agent === 1 ? '/child-a' : '/child-b', pair!.url).href
        })
      if (step === 2) {
        if (outputs.has('1-1') && outputs.has('2-1')) opened.resolve()
        // Keep both siblings live before listing or attempting cross-tab selection.
        await Promise.race([opened.promise, delay(5000, undefined, { ref: false })])
        return browserCall(id, { action: 'list' })
      }
      if (step === 3) return browserCall(id, { action: 'selectTab', tabId: parentTab })
      if (step === 4) {
        const sibling = outputs.get(agent === 1 ? '2-1' : '1-1')
        const tabId = sibling?.match(/"tabId"\s*:\s*"([^"]+)"/)?.[1]
        return browserCall(id, { action: 'selectTab', tabId })
      }
      if (step === 5) return browserCall(id, { action: 'show' })
      if (step === 6) return browserCall(id, { action: 'snapshot' })
      if (outputs.has('1-6') && outputs.has('2-6')) ready.resolve()
      return assistantMessageResponse('done-' + id, 'msg-' + id, '已读取')
    }
    const backend = await startMockBackend({ responses: Array.from({ length: 22 }, () => reply) })
    try {
      app = await launchApp(backend, [], browserLaunchOptions)
      const page = await app.firstWindow()
      await ensureLocalProjectSelected(page)
      pair = await openBrowserPair(app, page)
      await pair.allowCatalog()
      await sendComposerMessage(page, '请同时启动两个子任务，各自独立读取页面，最后核对原始草稿。')
      await expect(page.locator('[data-role="assistant"]').last()).toContainText('父页已核对')
      expect(threads.size).toBe(3)
      expect([...visible].sort()).toEqual([0, 1, 2])
      expect(parentTab).toBeTruthy()
      for (const child of [1, 2]) {
        const created = JSON.parse(outputs.get(child + '-1') ?? '{}')
        const listed = JSON.parse(outputs.get(child + '-2') ?? '{}')
        expect(listed.tabs).toEqual([
          expect.objectContaining({ tabId: created.tabId, title: '同名草稿', visible: false })
        ])
        expect(outputs.get(child + '-3')).toContain('tab_not_found')
        expect(outputs.get(child + '-4')).toContain('tab_not_found')
        expect(outputs.get(child + '-5')).toContain('permission_denied')
        expect(outputs.get(child + '-6')).toContain(child === 1 ? '甲页正文' : '乙页正文')
        expect(outputs.get(child + '-6')).not.toContain(child === 1 ? '乙页正文' : '甲页正文')
        expect(outputs.get(child + '-6')).not.toContain(pair.marker)
      }
      expect(outputs.get('0-4')).toContain(pair.marker)
      expect(await app.evaluate(() => Reflect.get(globalThis, 'fixtureSitePrompts'))).toBe(2)
      await expect(pair.tabs).toHaveCount(2)
      await expect
        .poll(() =>
          app!.evaluate(
            ({ webContents }) =>
              webContents.getAllWebContents().filter((wc) => /\/child-[ab]$/.test(wc.getURL()))
                .length
          )
        )
        .toBe(0)
    } finally {
      pair?.close()
      await closeApp(app)
      await backend.close()
    }
  })
}
