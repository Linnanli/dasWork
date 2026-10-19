// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { AssistantRenderUnitView } from './AssistantRenderUnitView'
import { ConversationPresentationProvider } from './ConversationPresentationProvider'
import type { AssistantRenderUnit } from '@/lib/assistantRenderUnits'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let root: Root, container: HTMLDivElement
const personal = vi.fn(),
  openReview = vi.fn()
vi.mock('@/components/local-git-review/LocalGitReviewProvider', () => ({
  useLocalGitReview: () => ({ target: { cwd: '/repo' }, openReview, notifyGitOperation: personal })
}))
beforeEach(() => {
  personal.mockClear()
  openReview.mockClear()
  Object.defineProperty(window, 'desktopApp', {
    value: { codex: new Proxy({}, { get: () => personal }), git: { applyTurnPatch: personal } },
    configurable: true
  })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
})
function entry(
  itemType: string,
  item: Record<string, unknown>,
  renderMode: 'custom' | 'tool' = 'custom'
): AssistantRenderUnit {
  return {
    type: 'entry',
    key: 'unit',
    target: { id: 'unit', itemIds: ['unit'] },
    partIndex: 0,
    partIndices: [0],
    part: renderMode === 'tool' ? item : {},
    itemType,
    item,
    renderMode
  }
}
async function render(unit: AssistantRenderUnit, nested = false): Promise<void> {
  await act(async () => {
    const child = (
      <AssistantRenderUnitView
        unit={unit}
        pendingStatusText="正在处理"
        canOpenLocalPaths={false}
        renderText={(text) => <p>{text}</p>}
        readOnly={!nested}
      />
    )
    root.render(
      nested ? (
        <ConversationPresentationProvider readOnly>{child}</ConversationPresentationProvider>
      ) : (
        child
      )
    )
    await Promise.resolve()
  })
}
it('keeps original resource cards without probing personal filesystem or opening actions', async () => {
  await render(
    entry('endResources', {
      resources: [
        { type: 'file', path: '/private/report.pdf', title: '原报告' },
        { type: 'website', url: 'https://example.invalid', title: '原网页' }
      ]
    })
  )
  expect(container.textContent).toContain('原报告')
  expect(personal).not.toHaveBeenCalled()
  for (const button of container.querySelectorAll('button'))
    if (button.textContent?.includes('打开')) {
      expect(button.disabled).toBe(true)
      await act(async () => button.click())
    }
  expect(personal).not.toHaveBeenCalled()
  expect(container.textContent).not.toContain('正在确认本地资源')
})
it('retains diff summaries and hover patches while disabling review and patch mutation', async () => {
  await render(
    entry('turnDiff', {
      status: 'completed',
      files: [{ path: 'file.ts', diff: '--- a/file.ts\n+++ b/file.ts\n-old\n+new\n' }],
      patchBatches: [{ cwd: '/repo', gitRoot: '/repo', diff: 'patch' }]
    })
  )
  expect(container.textContent).toContain('file.ts')
  for (const button of container.querySelectorAll('button'))
    if (['审核', '撤销'].some((text) => button.textContent?.includes(text))) {
      expect(button.disabled).toBe(true)
      await act(async () => button.click())
    }
  expect(personal).not.toHaveBeenCalled()
  expect(openReview).not.toHaveBeenCalled()
})
it.each(['imageGeneration', 'file'])(
  'preserves %s records without resolving images through the personal API',
  async (type) => {
    const unit: AssistantRenderUnit =
      type === 'file'
        ? {
            type: 'unknown',
            key: 'image',
            target: { id: 'image', itemIds: ['image'] },
            partIndex: 0,
            partIndices: [0],
            part: { type: 'file', mediaType: 'image/png', url: '/private/image.png' }
          }
        : entry(type, { images: [{ url: '/private/image.png' }] })
    await render(unit)
    expect(container.querySelector('[data-slot=media-preview-unavailable]')).not.toBeNull()
    expect(container.querySelector('img')).toBeNull()
    expect(personal).not.toHaveBeenCalled()
  }
)
it('shows pending approval without actionable personal approvals or injected tool UI', async () => {
  await render(
    entry(
      'shell',
      {
        toolName: 'shell',
        toolCallId: 'call',
        input: { command: 'echo hi' },
        state: 'approval-requested',
        toolUI: <button onClick={personal}>Injected action</button>
      },
      'tool'
    )
  )
  expect(container.textContent).toContain('确认入口尚未接入')
  expect(container.textContent).not.toContain('Allow')
  expect(container.textContent).not.toContain('Injected action')
  expect(personal).not.toHaveBeenCalled()
})
it('cannot re-enable host actions with a nested presentation provider', async () => {
  await render(entry('imageGeneration', { images: [{ url: '/private/image.png' }] }), true)
  expect(container.querySelector('img')).toBeNull()
  expect(container.textContent).toContain('尚未接入')
  expect(personal).not.toHaveBeenCalled()
})
it('keeps subagent names/status as display without fake conversation navigation', async () => {
  await render({
    type: 'subagent-activity-group',
    key: 'agents',
    target: { id: 'agents', itemIds: ['agents'] },
    partIndices: [0],
    status: 'active',
    agents: [
      {
        eventId: 'agent',
        agentPath: '/agent',
        threadId: 'foreign-thread',
        displayName: '执行助手',
        displayStatus: 'active'
      }
    ]
  })
  expect(container.textContent).toContain('执行助手')
  expect(container.querySelector('button')).toBeNull()
  expect(personal).not.toHaveBeenCalled()
})
