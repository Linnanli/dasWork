import { useRef, useState } from 'react'
import { toast } from 'sonner'
import type { SidebarConversation, SidebarPreferences } from '../../../shared/codexIpcApi'
import type { ProjectSelection } from '../../../shared/projects/projectTypes'
import type { ProjectStateController } from '../projects/useProjectState'
import type { ConversationStateController } from './useConversationState'
import type { SidebarConversationView as Chat, SidebarProjectGroup as Group } from './sidebarTypes'
import { chatKey, itemChats, type Section, type buildLayout } from './sidebarLayout'
import type { Action, Actions } from './sidebarMenuActions'
import type { Prompt } from './SidebarPrompt'

type ArchiveScope = 'priority' | { title: string }
type Target = { projectId: string | null; label: string }

export function localTarget(group: Group): Target | null {
  const s = group.selection
  if (s.projectKind === 'remote' || s.projectKind === 'projectless') return null
  return { projectId: s.projectKind === 'local' ? s.projectId : s.path, label: group.label }
}
const unassigned: Target = { projectId: null, label: '移出项目' }
const chatId = (chat: Chat): string => chat.threadId ?? chat.id
function supportsLocalChanges(chat: Chat): boolean {
  const project = chat.projectAssignment
  return (
    project?.projectKind !== 'remote' &&
    !(project?.projectKind === 'local' && project.managedWorktree)
  )
}
const movable = (chat: Chat): boolean => !chat.running && supportsLocalChanges(chat)
type Args = {
  state: ConversationStateController
  projects: ProjectStateController
  open: (id: string) => void
  start: (selection?: ProjectSelection, section?: string) => void
  groups: Group[]
  layout: ReturnType<typeof buildLayout>
  clearSelection: () => void
}
type SidebarActions = {
  project: ProjectSelection | 'new' | undefined
  setProject: (value?: ProjectSelection | 'new') => void
  prompt: Prompt | undefined
  setPrompt: React.Dispatch<React.SetStateAction<Prompt | undefined>>
  pin: (keys: string[], value: boolean, before?: string) => Promise<void>
  pinned: Set<string>
  readAction: (chats: Chat[]) => Action
  mark: (chats: Chat[], unread: boolean) => Promise<void>
  rename: (chat: Chat) => void
  move: (chats: Chat[], target: Target, confirmation?: string) => Promise<void>
  archive: (chats: Chat[], scope?: ArchiveScope) => Promise<void>
  copy: (chat: Chat, kind: 'link' | 'markdown' | 'path') => Promise<void>
  chatMenu: (chats: Chat[]) => Promise<Actions>
  projectMenu: (group: Group) => Actions
  removeProject: (selection: ProjectSelection, label: string) => void
  sectionMenuActions: (section: Section) => Actions
  toggleGroup: (group: Group) => Promise<void>
  changeSection: (keys: string[], destination?: string, before?: string) => Promise<void>
  editSection: (section?: Section, keys?: string[]) => void
}
export function useSidebarActions({
  state,
  projects,
  groups,
  layout,
  open,
  start,
  clearSelection
}: Args): SidebarActions {
  const p = state.preferences
  const [prompt, setPrompt] = useState<Prompt>()
  const [project, setProject] = useState<ProjectSelection | 'new'>()

  const forks = useRef(new Map<string, string>())
  const prefs = state.setPreferences
  const allPins = p.pinned ?? []
  const pinned = new Set(allPins)
  const sections = p.sections ?? []
  const changeSection = async (
    keys: string[],
    destination?: string,
    before?: string
  ): Promise<void> => {
    await prefs({ section: { type: 'assign', keys, id: destination, before } })
    clearSelection()
  }
  const editSection = (section?: Section, keys: string[] = []): void =>
    setPrompt({
      title: section ? '编辑分区' : '新建分区',
      description: '分区只用于整理侧栏，不会更改工作目录。',
      initial: section?.title ?? '',
      button: section ? '保存' : '创建分区',
      submit: async (title) => {
        await prefs({
          section: section
            ? { type: 'rename', id: section.id, title }
            : { type: 'create', id: 'section:' + crypto.randomUUID(), title, keys }
        })
        clearSelection()
      }
    })
  const sectionMenu = (keys: string[]): Actions[number] => ({
    label: '分区',
    icon: 'section',
    children: [
      ...sections.map((s) => ({
        label: s.title,
        checked: keys.every((k) => s.items.includes(k)),
        invoke: () => changeSection(keys, s.id)
      })),
      ...(sections.some((s) => keys.some((k) => s.items.includes(k)))
        ? [{ label: '移出分区', invoke: () => changeSection(keys) }]
        : []),
      ...(sections.length ? [null] : []),
      { label: '新建分区', icon: 'new', invoke: () => editSection(undefined, keys) }
    ]
  })
  const pin = async (keys: string[], value: boolean, before?: string): Promise<void> => {
    await prefs({ pin: { keys, value, before } })
    clearSelection()
  }
  function pinAction(keys: string[], isChat = false): Action {
    const wasPinned = keys.every((key) => pinned.has(key))
    return {
      label: wasPinned ? '取消置顶' : '置顶',
      icon: wasPinned ? 'unpin' : 'pin',
      accelerator: isChat ? 'CmdOrCtrl+Alt+P' : undefined,
      invoke: () => pin(keys, !wasPinned)
    }
  }
  const mark = async (chats: Chat[], unread: boolean): Promise<void> => {
    await prefs({ readMarks: chats.map(({ id, updatedAt }) => ({ id, updatedAt, unread })) })
    clearSelection()
  }
  const readAction = (chats: Chat[]): Action => {
    const unread = !chats.every((chat) => chat.unread)
    return {
      label: unread ? '标为未读' : '标为已读',
      icon: 'read',
      accelerator: chats.length === 1 ? 'CmdOrCtrl+Shift+U' : undefined,
      invoke: () => mark(chats, unread)
    }
  }
  const readAll = (chats: Chat[]): Action => ({
    label: '全部标为已读',
    icon: 'check',
    disabled: !chats.some((c) => c.unread),
    invoke: () =>
      mark(
        chats.filter((c) => c.unread),
        false
      )
  })
  const rename = (chat: Chat): void =>
    setPrompt({
      title: '重命名会话',
      description: '为会话输入新名称。',
      initial: chat.title ?? '',
      button: '保存',
      submit: (title) => state.renameConversation({ conversationId: chat.id, title })
    })
  const move = async (chats: Chat[], target: Target, confirmation?: string): Promise<void> => {
    const threadIds = [...new Set(chats.filter(movable).map(chatId))]
    if (!threadIds.length) throw new Error('所选会话正在运行或不支持移动')
    const result = await window.desktopApp.conversationActions.move({
      threadIds,
      projectId: target.projectId,
      confirmation
    })
    if (result.status === 'confirmation') {
      setPrompt({
        title: '要将来源文件夹添加到「' + target.label + '」吗？',
        description: '此项目中的所有会话都将可以访问以下文件夹。',
        folders: result.folders,
        button: '添加并移动',
        submit: () => move(chats, target, result.confirmation)
      })
      return
    }
    if (chats.length > threadIds.length)
      toast.info('已跳过 ' + (chats.length - threadIds.length) + ' 条正在运行或不支持移动的会话')
    clearSelection()
  }
  const permanentlyDelete = async (
    chat: SidebarConversation,
    confirmation?: string
  ): Promise<void> => {
    const result = await window.desktopApp.conversationActions.delete({
      threadId: chatId(chat),
      confirmation
    })
    if (result.status === 'confirmation') {
      setPrompt({
        title: '永久删除会话？',
        description:
          '将永久删除「' +
          (chat.title ?? '新对话') +
          '」' +
          (result.childThreadIds.length
            ? '及其 ' + result.childThreadIds.length + ' 条子代理会话'
            : '') +
          '。此操作无法撤销，项目文件将保留。',
        destructive: true,
        button: '永久删除',
        submit: () => permanentlyDelete(chat, result.confirmation)
      })
      return
    }
    clearSelection()
  }
  const archive = async (chats: Chat[], scope?: ArchiveScope): Promise<void> => {
    const ids = [...new Set(chats.map((chat) => chat.id))]
    if (!ids.length) return
    const commit = async (): Promise<void> => {
      const failedStops: { conversationId: string; success: boolean; error: string }[] = []
      for (const chat of chats.filter((c) => c.running)) {
        try {
          await state.interruptConversation({ conversationId: chat.id })
        } catch {
          failedStops.push({ conversationId: chat.id, success: false, error: '无法停止当前任务' })
        }
      }
      const eligible = ids.filter((id) => !failedStops.some((f) => f.conversationId === id))
      const results = [
        ...failedStops,
        ...(eligible.length ? await state.archiveConversations(eligible) : [])
      ]
      const failed = results.filter((r) => !r.success || r.error)
      if (failed.length)
        toast.error(
          failed
            .map(
              (r) =>
                (chats.find((c) => c.id === r.conversationId)?.title ?? '会话') +
                ' · ' +
                (r.error ?? '归档失败')
            )
            .join('，')
        )
      if (
        chats.some((c) => c.active && results.some((r) => r.success && r.conversationId === c.id))
      )
        start()
      clearSelection()
    }
    const running = chats.some((chat) => chat.running)
    if (scope === 'priority') {
      setPrompt({
        title: running
          ? '停止并归档 ' + ids.length + ' 个聊天？'
          : '归档 ' + ids.length + ' 个优先聊天？',
        description: running
          ? '归档会停止正在进行的工作。之后可以在「设置 → 已归档的聊天」中找回这些聊天。'
          : '只归档优先事项中的聊天，最近的聊天不会被归档。',
        button: running ? '停止并归档' : '归档',
        submit: commit
      })
      return
    }
    const warn = running || chats.some((c) => c.attention || c.schedule)
    if (scope || chats.length > 1 || warn) {
      setPrompt({
        title: scope ? '归档「' + scope.title + '」中的会话？' : '归档会话？',
        description:
          (warn ? '正在运行的任务将停止，请检查相关的自动化和待处理请求。' : '') +
          '将归档 ' +
          ids.length +
          ' 条会话。之后可以在「设置 → 已归档的聊天」中找回。',
        button: '归档',
        submit: commit
      })
    } else await commit()
  }
  const archiveGroup = (chats: Chat[], title: string): Action => ({
    label: '归档所有会话',
    disabled: !chats.length,
    icon: 'archive',
    invoke: () => archive(chats, { title })
  })
  const removeProject = (selection: ProjectSelection, label: string): void =>
    setPrompt({
      title: '移除「' + label + '」？',
      description: '本地文件和现有会话都会保留。',
      destructive: true,
      button: '移除项目',
      submit: async () => {
        await projects.removeProject(selection)
        setProject(undefined)
      }
    })
  const projectMenu = (group: Group): Actions => {
    const local = localTarget(group)
    return [
      pinAction([group.id]),
      ...(local
        ? [
            {
              label: '编辑项目',
              icon: 'settings' as const,
              invoke: () => setProject(group.selection)
            },
            {
              label:
                window.desktopApp?.environment?.platform === 'darwin'
                  ? '在访达中显示'
                  : '在文件管理器中显示',
              icon: 'folder' as const,
              invoke: () => projects.revealProject?.(group.selection)
            }
          ]
        : []),
      null,
      sectionMenu([group.id]),
      null,
      ...(group.conversations.some((c) => c.unread) ? [readAll(group.conversations)] : []),
      archiveGroup(group.conversations, group.label),
      null,
      {
        label: '移除项目',
        icon: 'remove',
        invoke: () => removeProject(group.selection, group.label)
      }
    ]
  }
  const fork = async (chat: Chat, destination: 'local' | 'worktree'): Promise<void> => {
    const threadId = chatId(chat)
    const key = threadId + ':' + destination
    const requestId = forks.current.get(key) ?? crypto.randomUUID()
    forks.current.set(key, requestId)
    const result = await window.desktopApp.conversationActions.fork({
      threadId,
      requestId,
      destination
    })
    forks.current.delete(key)
    open(result.threadId)
  }
  const copy = async (chat: Chat, kind: 'link' | 'markdown' | 'path'): Promise<void> => {
    if (kind === 'link')
      await window.desktopApp.conversations.copyLocalLink({ conversationId: chat.id })
    else if (kind === 'path' && chat.cwd) await navigator.clipboard.writeText(chat.cwd)
    else if (kind === 'markdown') {
      const { messages } = await window.desktopApp.conversations.openConversation({
        conversationId: chat.id,
        readOnly: true
      })
      const blocks = messages.flatMap((message) => {
        const content = message.parts
          .flatMap((part) => (part.type === 'text' ? [part.text] : []))
          .join('\n')
        if (!content || message.role === 'system') return []
        return ['## ' + (message.role === 'user' ? '用户' : '助手') + '\n\n' + content]
      })
      await navigator.clipboard.writeText(['# ' + (chat.title ?? '新对话'), ...blocks].join('\n\n'))
    } else throw new Error('当前会话没有工作目录')
    toast.success('已复制')
  }
  const chatMenu = async (chats: Chat[]): Promise<Actions> => {
    const chat = chats[0],
      single = chats.length === 1,
      keys = chats.map((chat) => chatKey(chat.id))
    const actions: Actions = []
    if (single)
      actions.push({
        label: '重命名',
        icon: 'edit',
        accelerator: 'CmdOrCtrl+Alt+R',
        invoke: () => rename(chat)
      })
    actions.push(pinAction(keys, single), readAction(chats))
    const moveCandidates = chats.filter(movable)
    if (moveCandidates.length) {
      const targets: Action[] = []
      if (moveCandidates.some((c) => layout.parents.has(c.id)))
        targets.push({ label: unassigned.label, invoke: () => move(chats, unassigned) })
      for (const group of groups) {
        const target = localTarget(group)
        if (!target || moveCandidates.every((c) => layout.parents.get(c.id) === group)) continue
        targets.push({ label: target.label, invoke: () => move(chats, target) })
      }
      if (targets.length) actions.push({ label: '项目', icon: 'project', children: targets })
    }
    actions.push(sectionMenu(keys))
    if (single) {
      actions.push(null, {
        label: '在新窗口中打开',
        icon: 'window',
        invoke: () => window.desktopApp.conversations.openInNewWindow({ conversationId: chat.id })
      })
      if (chat.projectAssignment?.projectKind !== 'remote' && !chat.archived) {
        const local =
          chat.projectAssignment?.projectKind === 'local' ? chat.projectAssignment : undefined
        const children: Action[] = [
          {
            label: local?.managedWorktree ? '在同一工作树中分叉' : '在本地分叉',
            icon: 'fork',
            disabled: chat.running,
            invoke: () => fork(chat, 'local')
          }
        ]
        if (local && !chat.running && window.desktopApp.git?.resolveRepositoryTarget) {
          const git = await window.desktopApp.git
            .resolveRepositoryTarget({
              target: { conversationId: chat.id, threadId: chatId(chat) }
            })
            .catch(() => undefined)
          if (
            git?.status === 'ready' &&
            git.target.hostId === 'local' &&
            git.target.cwd === git.target.gitRoot
          ) {
            children.push({
              label: '分叉到新工作树',
              icon: 'fork',
              invoke: () =>
                setPrompt({
                  title: '分叉到新工作树？',
                  description:
                    '将在独立的 Git 工作树中继续这段会话，并复制当前改动、未跟踪的普通文件和指定的忽略文件。原会话和项目文件会保留。',
                  button: '创建工作树并分叉',
                  submit: () => fork(chat, 'worktree')
                })
            })
          }
        }
        actions.push({ icon: 'fork', label: '分叉', children })
      }
      actions.push(null, {
        label: '复制',
        icon: 'copy',
        children: [
          {
            label: '复制会话链接',
            icon: 'link',
            accelerator: 'CmdOrCtrl+Alt+L',
            invoke: () => copy(chat, 'link')
          },
          { label: '复制为 Markdown', icon: 'copy', invoke: () => copy(chat, 'markdown') },
          {
            label: '复制工作目录',
            icon: 'folder',
            disabled: !chat.cwd,
            accelerator: 'CmdOrCtrl+Shift+C',
            invoke: () => copy(chat, 'path')
          }
        ]
      })
    }
    actions.push(null, {
      label: '归档',
      icon: 'archive',
      accelerator: single ? 'CmdOrCtrl+Shift+A' : undefined,
      invoke: () => archive(chats)
    })
    if (single && !chat.running && chat.projectAssignment?.projectKind !== 'remote')
      actions.push({ label: '永久删除', icon: 'trash', invoke: () => permanentlyDelete(chat) })
    return actions
  }
  function sectionMenuActions(section: Section): Actions {
    const chats = itemChats(section.all)
    const newSection: Action = { label: '新建分区', icon: 'new', invoke: () => editSection() }
    if (section.id === 'pinned')
      return (['updated_at', 'manual'] as const).map((key) => ({
        label: key === 'manual' ? '手动排序' : '最近更新',
        checked: (p.pinOrder ?? 'manual') === key,
        invoke: () => prefs({ pinOrder: key })
      }))
    if (section.custom)
      return [
        { label: '编辑分区', icon: 'settings', invoke: () => editSection(section) },
        null,
        readAll(chats),
        archiveGroup(chats, section.title),
        null,
        newSection,
        {
          label: '移除分区',
          icon: 'remove',
          invoke: () =>
            setPrompt({
              title: '移除「' + section.title + '」？',
              description: '仅移除分区，已有项目和会话都会保留。',
              button: '移除',
              submit: () => prefs({ section: { type: 'remove', id: section.id } })
            })
        }
      ]
    const modes: SidebarPreferences['organizeMode'][] = ['project', 'chronological']
    if (projects.state?.remoteProjects.length) modes.push('connection')
    return [
      {
        label: '组织侧栏',
        icon: 'organize',
        children: modes.map((mode) => ({
          label: {
            project: '按项目',
            'recent-projects': '按最近项目',
            chronological: '单列表',
            connection: '按连接'
          }[mode],
          icon: mode === 'chronological' ? 'section' : 'folder',
          checked:
            mode === p.organizeMode || (mode === 'project' && p.organizeMode === 'recent-projects'),
          invoke: () => prefs({ organizeMode: mode })
        }))
      },
      {
        label: '会话排序',
        icon: 'sort',
        children: (['updated_at', 'manual'] as const).map((key) => ({
          label: key === 'updated_at' ? '最近更新' : '手动排序',
          checked: key === (p.sortKey === 'created_at' ? 'updated_at' : p.sortKey),
          invoke: () => prefs({ sortKey: key })
        }))
      },
      ...(p.organizeMode !== 'chronological'
        ? [
            null,
            {
              groupLabel: '显示',
              label: '项目会话',
              checked: p.includeProjectChats !== false,
              invoke: () => prefs({ includeProjectChats: p.includeProjectChats === false })
            }
          ]
        : []),
      null,
      newSection,
      ...(p.organizeMode === 'chronological'
        ? [{ label: '新建项目', icon: 'folder' as const, invoke: () => setProject('new') }]
        : [])
    ]
  }
  const toggleGroup = (group: Group): Promise<void> =>
    prefs({ collapse: { groupId: group.id, collapsed: !group.collapsed } })
  return {
    project,
    setProject,
    prompt,
    setPrompt,
    pin,
    pinned,
    mark,
    readAction,
    rename,
    move,
    archive,
    copy,
    chatMenu,
    projectMenu,
    removeProject,
    sectionMenuActions,
    toggleGroup,
    changeSection,
    editSection
  }
}
