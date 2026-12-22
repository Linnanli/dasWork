// @vitest-environment jsdom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'

import type { NativeContextMenuItem } from '../../../shared/nativeContextMenuApi'
import { SidebarRoot } from './SidebarRoot'
import type { ProjectStateController } from '../projects/useProjectState'
import type { ConversationStateController } from './useConversationState'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@assistant-ui/react', () => ({
  ThreadListPrimitive: {
    New: ({ children }: { children: React.ReactNode }) => (
      <div data-primitive="ThreadList.New">{children}</div>
    )
  }
}))

const projectState: ProjectStateController = {
  state: {
    workspaceRootOptions: [
      {
        root: '/repo/path',
        label: 'Path Repo',
        hostId: 'local',
        addedAt: '2026-06-30T00:00:00.000Z',
        lastOpenedAt: '2026-06-30T00:00:00.000Z'
      }
    ],
    localProjects: {
      local: {
        id: 'local',
        kind: 'local',
        name: 'Desktop App',
        hostId: 'local',
        createdAt: '2026-06-30T00:00:00.000Z',
        updatedAt: '2026-06-30T00:00:00.000Z',
        writableRoots: ['/repo/local']
      }
    },
    remoteProjects: [],
    projectOrder: ['local'],
    pinnedProjectIds: [],
    projectWritableRoots: {},
    threadProjectAssignments: {},
    threadWritableRoots: {},
    threadWorkspaceRootHints: {},
    threadProjectlessOutputDirectories: {},
    projectlessThreadIds: [],
    projectlessHints: {},
    activeProjectSelection: { projectKind: 'local', projectId: 'local' },
    activeWorkspaceRoots: ['/repo/local']
  },
  hasSelection: true,
  currentLabel: 'Desktop App',
  currentDetail: '/repo/local',
  pickWorkspaceRoot: vi.fn(async () => null),
  pickProjectSources: vi.fn(async () => []),
  editLocalProject: vi.fn(),
  revealProject: vi.fn(),
  createBlankProject: vi.fn(),
  createLocalProject: vi.fn(),
  selectProject: vi.fn(async () => undefined),
  renameProject: vi.fn(async () => undefined),
  removeProject: vi.fn(async () => undefined)
}

const conversationState: ConversationStateController = {
  state: {
    loaded: true,
    error: undefined,
    archivedConversationIds: [],
    conversations: [
      {
        id: 'thread-local',
        title: 'Local thread',
        projectAssignment: { projectKind: 'local', projectId: 'local', cwd: '/repo/local' },
        updatedAt: '2026-06-30T03:00:00.000Z',
        cwd: '/repo/local'
      },
      {
        id: 'thread-quick',
        title: 'Scratch',
        projectAssignment: {
          projectKind: 'projectless',
          cwd: '/tmp/thread-quick',
          workspaceRoot: '/tmp/thread-quick',
          outputDirectory: '/tmp/thread-quick/out'
        },
        updatedAt: '2026-06-30T04:00:00.000Z',
        cwd: '/tmp/thread-quick'
      }
    ]
  },
  preferences: {
    organizeMode: 'project',
    sortKey: 'updated_at',
    collapsedSectionIds: [],
    collapsedGroupIds: []
  },
  refresh: vi.fn(async () => undefined),
  openConversation: vi.fn(async () => undefined),
  archiveConversations: vi.fn(async () => []),
  archiveConversation: vi.fn(async () => undefined),
  unarchiveConversation: vi.fn(async () => undefined),
  renameConversation: vi.fn(async () => undefined),
  interruptConversation: vi.fn(async () => undefined),
  setPreferences: vi.fn(async () => undefined)
}

describe('SidebarRoot', () => {
  const onNewChat = vi.fn()

  it('navigates the ninth visible chat across six projects before and after expanding seven rows', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const open = vi.fn()
    const base = projectState.state!
    const order = Array.from({ length: 6 }, (_, i) => 'project-' + i)
    const projects = order.map((id) => ({
      ...base.localProjects.local,
      id,
      name: id,
      writableRoots: ['/repo/' + id]
    }))
    const conversations = order.flatMap((projectId) =>
      Array.from({ length: 7 }, (_, i) => ({
        id: projectId + '-' + i,
        title: '会话 ' + i,
        updatedAt: '2026-06-30T03:00:0' + (6 - i) + '.000Z',
        projectAssignment: { projectKind: 'local' as const, projectId, cwd: '/repo/' + projectId }
      }))
    )
    vi.stubGlobal('desktopApp', { environment: { platform: 'darwin' } })
    const jump = async (): Promise<void> => {
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', { key: '9', metaKey: true, cancelable: true })
        )
      })
    }
    try {
      await act(async () =>
        root.render(
          <SidebarRoot
            nativeBackdrop={false}
            projectState={{
              ...projectState,
              state: {
                ...base,
                workspaceRootOptions: [],
                projectOrder: order,
                localProjects: Object.fromEntries(projects.map((project) => [project.id, project]))
              }
            }}
            conversationState={{
              ...conversationState,
              state: { ...conversationState.state, conversations }
            }}
            onNewChat={onNewChat}
            onOpenConversation={open}
          />
        )
      )
      const rows = (section: string): NodeListOf<Element> =>
        container.querySelectorAll('[data-section="' + section + '"] [data-sidebar-thread]')
      expect(rows('projects')).toHaveLength(30)
      expect(rows('recent')).toHaveLength(10)
      await jump()
      expect(open).toHaveBeenCalledExactlyOnceWith('project-1-3')
      const expand = Array.from(container.querySelectorAll('button')).filter(
        (button) => button.textContent === '显示更多'
      )
      expect(expand).toHaveLength(7)
      await act(async () => {
        for (const button of expand) button.click()
      })
      expect(rows('projects')).toHaveLength(42)
      expect(rows('recent')).toHaveLength(42)
      await jump()
      expect(open).toHaveBeenCalledTimes(2)
      expect(open).toHaveBeenLastCalledWith('project-1-1')
    } finally {
      await act(async () => root.unmount())
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it('deduplicates visible rows across sections and invokes a native action only once', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const setPreferences = vi.fn(async () => undefined)
    const show = vi.fn(async (items: NativeContextMenuItem[]) => {
      const pin = items.find((item) => item.type === 'action' && item.label === '置顶')
      return pin?.type === 'action' ? pin.id : null
    })
    vi.stubGlobal('desktopApp', {
      nativeContextMenu: { show },
      environment: { platform: 'darwin' }
    })
    try {
      await act(async () =>
        root.render(
          <SidebarRoot
            nativeBackdrop={false}
            projectState={projectState}
            conversationState={{ ...conversationState, setPreferences }}
            onNewChat={onNewChat}
          />
        )
      )
      const first = container.querySelector<HTMLButtonElement>(
        '[data-section="projects"] [data-sidebar-thread="thread-local"] button'
      )!
      const last = container.querySelector<HTMLButtonElement>(
        '[data-section="recent"] [data-sidebar-thread="thread-quick"] button'
      )!
      await act(async () => first.click())
      await act(async () => {
        last.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
      })
      expect(container.querySelectorAll('[data-selected=true]')).toHaveLength(3)
      await act(async () => {
        last.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'F10',
            bubbles: true,
            shiftKey: true,
            cancelable: true
          })
        )
      })
      expect(show).toHaveBeenCalledOnce()
      expect(
        show.mock.calls[0][0].some((item) => item.type === 'action' && item.label === '永久删除')
      ).toBe(false)
      expect(setPreferences).toHaveBeenCalledOnce()
      expect(setPreferences).toHaveBeenCalledWith({
        pin: { keys: ['chat:thread-local', 'chat:thread-quick'], value: true }
      })
      expect(container.querySelectorAll('[data-selected=true]')).toHaveLength(0)
    } finally {
      await act(async () => root.unmount())
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it.each([
    [true, false, true],
    [false, true, true],
    [false, false, true],
    [true, true, false]
  ])(
    'uses one menu and keyboard action for a selection with unread flags %s, %s',
    async (unread, other, target) => {
      const container = document.createElement('div')
      document.body.append(container)
      const root = createRoot(container)
      const setPreferences = vi.fn(async () => undefined)
      const conversations = conversationState.state.conversations.map((chat, i) => ({
        ...chat,
        active: i === 0,
        unread: i === 0 ? unread : other
      }))
      const show = vi
        .fn<(items: NativeContextMenuItem[]) => Promise<null>>()
        .mockResolvedValue(null)
      vi.stubGlobal('desktopApp', {
        nativeContextMenu: { show },
        environment: { platform: 'darwin' }
      })
      try {
        await act(async () =>
          root.render(
            <SidebarRoot
              nativeBackdrop={false}
              projectState={projectState}
              conversationState={{
                ...conversationState,
                state: { ...conversationState.state, conversations },
                setPreferences
              }}
              onNewChat={onNewChat}
            />
          )
        )
        const last = container.querySelector<HTMLButtonElement>(
          '[data-section="recent"] [data-sidebar-thread="thread-quick"] button'
        )!
        await act(async () => {
          last.dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
        })
        await act(async () => {
          last.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
        })
        expect(show.mock.calls[0][0]).toContainEqual(
          expect.objectContaining({ label: target ? '标为未读' : '标为已读' })
        )
        expect(container.querySelector('[aria-live="polite"]')?.textContent).toBe('已选择 2 条会话')
        expect(last.getAttribute('aria-pressed')).toBe('true')
        await act(async () => {
          window.dispatchEvent(
            new KeyboardEvent('keydown', {
              key: 'u',
              shiftKey: true,
              metaKey: true,
              cancelable: true
            })
          )
        })
        expect(setPreferences).toHaveBeenCalledExactlyOnceWith({
          readMarks: conversations.map(({ id, updatedAt }) => ({ id, updatedAt, unread: target }))
        })
        expect(container.querySelectorAll('[data-selected=true]')).toHaveLength(0)
      } finally {
        await act(async () => root.unmount())
        container.remove()
        vi.unstubAllGlobals()
      }
    }
  )

  it('targets the selection even when another conversation is active, and only retries the failed list on request', async () => {
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    const setPreferences = vi.fn(async () => undefined)
    const refresh = vi.fn(async () => undefined)
    const conversations = [
      ...conversationState.state.conversations,
      {
        id: 'active',
        title: 'Elsewhere',
        active: true,
        unread: true,
        updatedAt: '2026-06-29T00:00:00.000Z'
      }
    ]
    vi.stubGlobal('desktopApp', { environment: { platform: 'win32' } })
    try {
      await act(async () =>
        root.render(
          <SidebarRoot
            nativeBackdrop={false}
            projectState={projectState}
            conversationState={{
              ...conversationState,
              state: { ...conversationState.state, conversations, error: 'internal diagnostic' },
              refresh,
              setPreferences
            }}
            onNewChat={onNewChat}
          />
        )
      )
      expect(container.textContent).toContain('部分会话未能加载')
      expect(container.textContent).not.toContain('internal diagnostic')
      expect(refresh).not.toHaveBeenCalled()
      await act(async () => {
        container.querySelector<HTMLButtonElement>('[role="status"] button')!.click()
      })
      expect(refresh).toHaveBeenCalledOnce()
      await act(async () => {
        container
          .querySelector<HTMLButtonElement>(
            '[data-section="projects"] [data-sidebar-thread="thread-local"] button'
          )!
          .click()
      })
      await act(async () => {
        container
          .querySelector('[data-section="recent"] [data-sidebar-thread="thread-quick"] button')!
          .dispatchEvent(new MouseEvent('click', { shiftKey: true, bubbles: true }))
      })
      await act(async () => {
        window.dispatchEvent(
          new KeyboardEvent('keydown', {
            key: 'u',
            ctrlKey: true,
            shiftKey: true,
            cancelable: true
          })
        )
      })
      expect(setPreferences).toHaveBeenCalledExactlyOnceWith({
        readMarks: conversations
          .slice(0, 2)
          .map(({ id, updatedAt }) => ({ id, updatedAt, unread: true }))
      })
    } finally {
      await act(async () => root.unmount())
      container.remove()
      vi.unstubAllGlobals()
    }
  })

  it('renders the search entry, projects and recent chats with row actions', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
        />
      )
    })

    expect(container.textContent).toContain('新对话')
    const navigationContainer = container.querySelector<HTMLDivElement>('[aria-label="项目和会话"]')
    expect(navigationContainer).not.toBeNull()
    expect(navigationContainer?.getAttribute('data-slot')).toBe('scroll-area')
    expect(navigationContainer?.className).toContain('min-w-0')
    expect(navigationContainer?.className).toContain('overflow-hidden')
    const viewport = navigationContainer?.querySelector('[data-slot="scroll-area-viewport"]')
    expect(viewport).not.toBeNull()
    expect(viewport?.className).toContain('[&>div]:!block')
    expect(
      [...(viewport?.querySelectorAll('div') ?? [])].some(
        (element) => element.className.includes('w-full') && element.className.includes('min-w-0')
      )
    ).toBe(true)
    expect(navigationContainer?.textContent).not.toContain('新对话')
    expect(
      [...container.querySelectorAll('button')].some(
        (candidate) => candidate.textContent?.trim() === 'Quick chat'
      )
    ).toBe(false)
    const quickChatButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="新建无项目会话"]'
    )
    expect(quickChatButton).not.toBeNull()
    expect(quickChatButton?.className).toContain('opacity-0')
    expect(quickChatButton?.className).toContain('group-hover:opacity-100')
    expect(container.textContent).toContain('项目')
    expect(container.querySelector('button[aria-label="搜索"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="新建项目"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="插件"]')).toBeNull()
    expect(container.textContent).toContain('Desktop App')
    expect(container.textContent).toContain('Path Repo')
    expect(
      container.querySelector('button[aria-label="Desktop App"]')?.getAttribute('aria-expanded')
    ).toBe('true')
    expect(container.querySelector('button[aria-label="在 Desktop App 中新对话"]')).not.toBeNull()
    expect(container.querySelector('button[aria-label="Desktop App 的更多操作"]')).not.toBeNull()
    expect(container.textContent).not.toContain('/repo/local')
    expect(container.querySelector('[data-section="projects"]')?.textContent).toContain(
      'Local thread'
    )
    expect(container.querySelector('[data-section="recent"]')?.textContent).toContain(
      'Local thread'
    )
    expect(container.textContent).toContain('最近会话')
    expect(container.textContent).toContain('Scratch')
    expect(container.querySelector('[aria-label="归档「Scratch」"]')).not.toBeNull()
    expect(container.querySelector('[aria-label="置顶「Scratch」"]')).not.toBeNull()
    root.unmount()
  })

  it('opens activity next to search, keeps a just-read chat until cleared and restores the normal sidebar', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const updatedAt = new Date().toISOString()
    const open = vi.fn()
    const save = vi.fn(async () => undefined)
    const render = async (unread: boolean): Promise<void> => {
      await act(async () =>
        root.render(
          <SidebarRoot
            nativeBackdrop={false}
            projectState={projectState}
            onNewChat={onNewChat}
            onOpenConversation={open}
            conversationState={{
              ...conversationState,
              state: {
                ...conversationState.state,
                conversations: [
                  { id: 'read-me', title: '等待读取', updatedAt, unread },
                  {
                    id: 'scheduled',
                    title: '例行任务',
                    updatedAt,
                    source: 'automation',
                    schedule: { kind: 'run', unread: true },
                    unread: true
                  }
                ]
              },
              setPreferences: save
            }}
          />
        )
      )
    }
    const button = (label: string): HTMLButtonElement | null =>
      container.querySelector('button[aria-label="' + label + '"]')
    try {
      await render(true)
      const trigger = button('查看活动，需要关注')!
      expect(trigger.nextElementSibling).toBe(button('搜索'))
      await act(async () => trigger.click())
      expect(save).toHaveBeenCalledWith({ activityHintDismissed: true })
      expect(trigger.getAttribute('aria-pressed')).toBe('true')
      expect(container.textContent).not.toContain('例行任务')
      expect(container.querySelector('[data-section="priority"]')?.textContent).toContain(
        '等待读取'
      )
      expect(button('清除已读聊天')).toBeNull()
      await act(async () => button('等待读取，未读')!.click())
      expect(open).toHaveBeenCalledWith('read-me')
      expect(save).toHaveBeenCalledWith({
        readMarks: [{ id: 'read-me', unread: false, updatedAt }]
      })
      await render(false)
      expect(container.querySelector('[data-section="priority"]')?.textContent).toContain(
        '等待读取'
      )
      await act(async () => button('清除已读聊天')!.click())
      expect(container.querySelector('[data-section="priority"]')?.textContent).toContain(
        '暂无需要关注'
      )
      expect(container.querySelector('[data-section^="date:"]')?.textContent).toContain('等待读取')
      expect(save).toHaveBeenCalledTimes(2)
      await act(async () => button('关闭活动视图')!.click())
      expect(button('查看活动')).not.toBeNull()
      expect(container.textContent).toContain('例行任务')
      expect(container.querySelector('[data-section="projects"]')).not.toBeNull()
    } finally {
      await act(async () => root.unmount())
    }
  })

  it('shows the empty priority status for the actual list state and keeps cached dates on failure', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const refresh = vi.fn(async () => undefined)
    const render = async (loaded: boolean, error?: string): Promise<void> => {
      await act(async () =>
        root.render(
          <SidebarRoot
            nativeBackdrop={false}
            projectState={projectState}
            onNewChat={onNewChat}
            conversationState={{
              ...conversationState,
              refresh,
              state: {
                ...conversationState.state,
                loaded,
                error,
                conversations: [
                  { id: 'recent', title: '已加载的聊天', updatedAt: new Date().toISOString() }
                ]
              }
            }}
          />
        )
      )
    }
    try {
      await render(false)
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[aria-label="查看活动"]')!.click()
      )
      expect(container.textContent).toContain('正在检查未读聊天')
      await render(true, 'private diagnostic')
      expect(container.textContent).toContain('部分未读聊天暂时不可用')
      expect(container.textContent).not.toContain('private diagnostic')
      expect(container.textContent).toContain('已加载的聊天')
      expect(container.querySelectorAll('[role="status"]')).toHaveLength(1)
      await act(async () =>
        container.querySelector<HTMLButtonElement>('[role="status"] button')!.click()
      )
      expect(refresh).toHaveBeenCalledOnce()
      await render(true)
      expect(container.textContent).toContain('暂无需要关注的任务')
    } finally {
      await act(async () => root.unmount())
    }
  })

  it('starts a new conversation from the independent project action', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    vi.mocked(projectState.selectProject).mockClear()
    onNewChat.mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
        />
      )
    })

    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="在 Desktop App 中新对话"]'
    )
    await act(async () => button?.click())

    expect(projectState.selectProject).toHaveBeenCalledWith({
      projectKind: 'local',
      projectId: 'local'
    })
    expect(onNewChat).toHaveBeenCalledOnce()
    root.unmount()
  })

  it('does not render conversation list errors below the new chat action', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const erroredConversationState: ConversationStateController = {
      ...conversationState,
      state: {
        ...conversationState.state,
        error: 'The free quota has been exhausted.'
      }
    }

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={erroredConversationState}
          onNewChat={onNewChat}
        />
      )
    })

    expect(container.textContent).toContain('新对话')
    expect(container.textContent).not.toContain('The free quota has been exhausted.')
    root.unmount()
  })

  it('toggles a project group when the project label is clicked', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    vi.mocked(projectState.selectProject).mockClear()
    vi.mocked(conversationState.setPreferences).mockClear()
    onNewChat.mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
        />
      )
    })

    const button = container.querySelector<HTMLButtonElement>('button[aria-label="Desktop App"]')
    expect(button?.getAttribute('aria-expanded')).toBe('true')
    expect(button?.querySelector('.lucide-folder-open')).not.toBeNull()
    await act(async () => button?.click())

    expect(projectState.selectProject).not.toHaveBeenCalled()
    expect(onNewChat).not.toHaveBeenCalled()
    expect(conversationState.setPreferences).toHaveBeenCalledWith({
      collapse: { groupId: 'local:local', collapsed: true }
    })
    root.unmount()
  })

  it('opens a conversation when its row is clicked', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    vi.mocked(conversationState.openConversation).mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
        />
      )
    })

    const row = [...container.querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.includes('Scratch')
    )
    await act(async () => row?.dispatchEvent(new MouseEvent('click', { bubbles: true })))

    expect(conversationState.openConversation).toHaveBeenCalledWith({
      conversationId: 'thread-quick'
    })
    root.unmount()
  })

  it('routes project conversation clicks through the app callback when provided', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const onOpenConversation = vi.fn()
    vi.mocked(conversationState.openConversation).mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
          onOpenConversation={onOpenConversation}
        />
      )
    })

    const row = [...container.querySelectorAll('button')].find((candidate) =>
      candidate.textContent?.includes('Local thread')
    )
    await act(async () => row?.dispatchEvent(new MouseEvent('click', { bubbles: true })))

    expect(onOpenConversation).toHaveBeenCalledWith('thread-local')
    expect(conversationState.openConversation).not.toHaveBeenCalled()
    root.unmount()
  })

  it('shows a spinning loading icon instead of an interrupt button for running conversations', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const runningConversationState: ConversationStateController = {
      ...conversationState,
      state: {
        ...conversationState.state,
        conversations: [
          ...conversationState.state.conversations,
          {
            id: 'thread-running',
            title: 'Running thread',
            projectAssignment: {
              projectKind: 'projectless',
              cwd: '/tmp/thread-running',
              workspaceRoot: '/tmp/thread-running',
              outputDirectory: '/tmp/thread-running/out'
            },
            updatedAt: '2026-06-30T05:00:00.000Z',
            cwd: '/tmp/thread-running',
            running: true
          }
        ]
      }
    }

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={runningConversationState}
          onNewChat={onNewChat}
        />
      )
    })

    expect(container.querySelector('[aria-label="Interrupt Running thread"]')).toBeNull()
    const runningRow = container.querySelector('[aria-label="Running thread，运行中"]')
    const loaderIcon = runningRow?.querySelector('.lucide-loader')
    expect(runningRow?.tagName).toBe('BUTTON')
    expect(loaderIcon).not.toBeNull()
    expect(loaderIcon?.getAttribute('class')).toContain('animate-spin')
    root.unmount()
  })

  it('starts a new runtime conversation from the primary action', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    onNewChat.mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
        />
      )
    })

    const button = [...container.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === '新对话'
    )
    await act(async () => button?.click())

    expect(onNewChat).toHaveBeenCalledOnce()
    root.unmount()
  })

  it('opens the plugin center from the primary action without starting a chat', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    const onOpenPlugins = vi.fn()
    onNewChat.mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
          onOpenPlugins={onOpenPlugins}
          pluginsActive
        />
      )
    })

    const button = [...container.querySelectorAll('button')].find(
      (candidate) => candidate.textContent?.trim() === '插件'
    )
    await act(async () => button?.click())

    expect(button?.getAttribute('aria-current')).toBe('page')
    expect(button?.getAttribute('aria-label')).toBe('插件')
    expect(button?.getAttribute('title')).toBe('插件')
    expect(onOpenPlugins).toHaveBeenCalledOnce()
    expect(onNewChat).not.toHaveBeenCalled()
    root.unmount()
  })

  it('starts a projectless runtime conversation from the quick chats action', async () => {
    const container = document.createElement('div')
    const root = createRoot(container)
    onNewChat.mockClear()
    vi.mocked(projectState.selectProject).mockClear()

    await act(async () => {
      root.render(
        <SidebarRoot
          nativeBackdrop={false}
          projectState={projectState}
          conversationState={conversationState}
          onNewChat={onNewChat}
        />
      )
    })

    const button = container.querySelector<HTMLButtonElement>('button[aria-label="新建无项目会话"]')
    await act(async () => button?.click())

    expect(onNewChat).toHaveBeenCalledOnce()
    expect(projectState.selectProject).toHaveBeenCalledWith({ projectKind: 'projectless' })
    root.unmount()
  })
})
