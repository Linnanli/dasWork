import { useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Search, SettingsIcon } from 'lucide-react'
import { useAccountSession } from '../auth/AccountSessionContext'
import type { SettingsSection } from '@/settings/SettingsPage'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ActivityButton, ActivityList } from './SidebarActivity'
import { useSidebarActivity } from './useSidebarActivity'
import type { ProjectSelection } from '../../../shared/projects/projectTypes'
import type { ProjectStateController } from '../projects/useProjectState'
import { ProjectManagementDialog } from '../projects/ProjectManagementDialog'
import { ConversationRuntimeIndicatorContext } from './ConversationRuntimeIndicatorContext'
import { ConversationSearchDialog } from './ConversationSearchDialog'
import { SidebarPrompt } from './SidebarPrompt'
import { SidebarPrimaryActions } from './SidebarPrimaryActions'
import { SidebarChatsSection, MoreRows } from './SidebarChatsSection'
import { useSidebarDrag } from './useSidebarDrag'
import { ProjectGroupRow } from './ProjectGroupRow'
import { ConversationRow } from './ConversationRow'
import { buildSidebarViewModel } from './sidebarModel'
import {
  buildLayout,
  hiddenConversationPath,
  chatKey,
  toggle,
  selectedRange,
  type Section
} from './sidebarLayout'
import { useSidebarActions } from './useSidebarActions'
import { commandForKey, localKeyTarget } from './sidebarShortcuts'
import { run } from './sidebarMenuActions'
import type { SidebarConversationView as Chat } from './sidebarTypes'
import type { ConversationStateController } from './useConversationState'

type Props = {
  nativeBackdrop: boolean
  projectState: ProjectStateController
  conversationState: ConversationStateController
  onNewChat: (project?: ProjectSelection) => string | void
  onOpenConversation?: (conversationId: string) => void
  onOpenPlugins?: () => void
  onOpenSettings?: (section: SettingsSection) => void
  pluginsActive?: boolean
  onToggleSidebar?: () => void
  onDropFiles?: (chat: Chat, files: File[]) => void
}
const emptySubscribe = (): (() => void) => () => undefined
const emptySnapshot = (): string => ''
export function SidebarRoot({
  nativeBackdrop,
  projectState,
  conversationState: state,
  onNewChat,
  onOpenConversation,
  onOpenPlugins,
  onOpenSettings,
  pluginsActive = false,
  onToggleSidebar,
  onDropFiles
}: Props): React.JSX.Element {
  const name = useAccountSession()?.displayName?.trim() || '本地用户'
  const initials = name
    .split(/\s+/)
    .map((word) => Array.from(word)[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  const p = state.preferences
  const store = useContext(ConversationRuntimeIndicatorContext)
  const status = useSyncExternalStore(
    store?.subscribe ?? emptySubscribe,
    store?.getStatusKey ?? emptySnapshot
  )
  const [expanded, setExpanded] = useState<string[]>([])
  const [search, setSearch] = useState<'chats' | 'commands'>()
  const [selection, setSelection] = useState<string[]>([])
  const anchor = useRef<{ id: string; index: number } | null>(null)
  const pendingSections = useRef(new Map<string, string>())
  const model = useMemo(() => {
    void status
    const marks = new Map(p.readMarks?.map((mark) => [mark.id, mark]))
    const conversations = state.state.conversations.map((c): Chat => {
      const mark = marks.get(c.id)
      const live = store?.getSnapshot(c)
      const readOverride =
        mark && mark.updatedAt === c.updatedAt
          ? mark.unread
          : c.schedule?.kind === 'run' && c.schedule.unread
            ? true
            : undefined
      return { ...c, ...live, readOverride, unread: readOverride ?? live?.unread ?? c.unread }
    })
    return buildSidebarViewModel({
      projectState: projectState.state,
      conversations,
      preferences: p
    })
  }, [store, status, state.state.conversations, p, projectState.state])
  const activity = useSidebarActivity(model, state.setPreferences)
  const toggleActivity = (): void => {
    setSelection([])
    anchor.current = null
    activity.toggle()
  }
  const active = model.chronologicalChats.find((c) => c.active)
  const layout = useMemo(
    () => buildLayout(model, new Set(expanded), activity.view, active?.id),
    [model, expanded, activity.view, active?.id]
  )
  const first = layout.rows[0]?.section
  const emptyPriority = first?.id === 'priority' && !first.all.length
  const clearSelection = (): void => setSelection([])
  const open = (id: string): void => {
    clearSelection()
    const chat = layout.index.get(chatKey(id))?.chat
    if (chat?.unread) run(() => actions.mark([chat], false))
    if (onOpenConversation) onOpenConversation(id)
    else run(() => state.openConversation({ conversationId: id }))
  }
  const rail = useRef<HTMLDivElement>(null)
  const revealId = useRef<string | undefined>(undefined)
  useEffect(() => {
    const id = revealId.current
    if (!id || active?.id !== id || !layout.visibleIds.includes(id)) return
    const row = Array.from(
      rail.current?.querySelectorAll<HTMLElement>('[data-sidebar-thread]') ?? []
    ).find((el) => el.dataset.sidebarThread === id)
    if (row) {
      row.scrollIntoView?.({ block: 'nearest' })
      revealId.current = undefined
    }
  }, [active?.id, layout])
  const openSearchResult = async (id: string): Promise<void> => {
    let view = layout
    if (activity.view && !layout.visibleIds.includes(id)) {
      activity.close()
      view = buildLayout(model, new Set(expanded), undefined, id)
    }
    if (!view.visibleIds.includes(id)) {
      const path = hiddenConversationPath(view, id)
      if (path) await state.setPreferences({ collapse: { ...path, collapsed: false } })
    }
    revealId.current = id
    open(id)
  }
  const start = (selection?: ProjectSelection, section?: string): void => {
    clearSelection()
    const create = (): void => {
      const id = onNewChat(selection)
      if (section && id) pendingSections.current.set(id, section)
    }
    if (selection)
      run(async () => {
        await projectState.selectProject(selection)
        create()
      })
    else create()
  }
  const actions = useSidebarActions({
    state,
    projects: projectState,
    open,
    start,
    groups: model.projectGroups,
    layout,
    clearSelection
  })
  const { pinned, project, prompt } = actions
  useEffect(() => {
    if (!pendingSections.current.size) return
    for (const chat of state.state.conversations) {
      const origin = chat.originConversationId
      if (!origin || !pendingSections.current.has(origin)) continue
      const group = p.sections?.find((s) => s.id === pendingSections.current.get(origin))
      pendingSections.current.delete(origin)
      if (group)
        run(() =>
          state.setPreferences({
            section: {
              type: 'assign',
              id: group.id,
              keys: [chatKey(chat.id)],
              before: group.items[0]
            }
          })
        )
    }
  }, [state, p.sections])
  const selected = new Set(selection.filter((id) => layout.visibleIds.includes(id)))
  const selectedChats = [...selected].flatMap((id) => layout.index.get(chatKey(id))?.chat ?? [])
  function batch(c: Chat): Chat[] {
    return selected.has(c.id) ? selectedChats : [c]
  }
  const bind = useSidebarDrag(state, layout, actions, batch, onDropFiles)
  useEffect(() => {
    const listener = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && selection.length) {
        if (!event.defaultPrevented && !event.isComposing && !localKeyTarget(event))
          clearSelection()
        return
      }
      const command = commandForKey(event, window.desktopApp?.environment?.platform === 'darwin')
      if (command === undefined || localKeyTarget(event)) return
      const ids = layout.navigation
      let invoke: (() => unknown) | undefined
      if (typeof command === 'number' || command === 'previous' || command === 'next') {
        const pos = active ? ids.indexOf(active.id) : -1
        const index =
          typeof command === 'number' ? command : pos + (command === 'previous' ? -1 : 1)
        const id = ids[index]
        if (id)
          invoke = () => {
            if (activity.view) {
              if (index >= activity.view.limit) activity.showMore()
              revealId.current = id
            }
            open(id)
          }
      } else if (command === 'toggle') invoke = onToggleSidebar
      else if (command === 'new') invoke = () => start()
      else if (command === 'palette') invoke = () => setSearch('commands')
      else if (command === 'activity') invoke = toggleActivity
      else {
        const chats = selectedChats.length ? selectedChats : active ? [active] : []
        const chat = chats.length === 1 ? chats[0] : undefined
        if (command === 'pin' && chats.length) {
          const keys = chats.map((c) => chatKey(c.id))
          invoke = () => actions.pin(keys, !keys.every((k) => pinned.has(k)))
        } else if (command === 'read' && chats.length) invoke = actions.readAction(chats).invoke
        else if (command === 'archive' && chats.length) invoke = () => actions.archive(chats)
        else if (command === 'rename' && chat) invoke = () => actions.rename(chat)
        else if (command === 'link' && chat) invoke = () => actions.copy(chat, 'link')
        else if (command === 'path' && chat) invoke = () => actions.copy(chat, 'path')
      }
      if (invoke) {
        event.preventDefault()
        run(invoke)
      }
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  })
  const expand = (key: string): void => setExpanded((ids) => toggle(ids, key))
  const chatsFirst = search === 'chats'
  const commands = [
    { id: 'new', label: '新对话', onSelect: () => start() },
    { id: 'project', label: '新建项目', onSelect: () => actions.setProject('new') },
    { id: 'section', label: '新建分区', onSelect: () => actions.editSection() },
    { id: 'activity', label: '切换活动视图', onSelect: toggleActivity },
    { id: 'archive', label: '已归档的聊天', onSelect: () => onOpenSettings?.('archive') }
  ]
  let position = 0
  const row = (chat: Chat, section: Section, nested = false): React.JSX.Element => {
    const index = position++
    const key = chatKey(chat.id)
    const isPinned = pinned.has(key)
    return (
      <ConversationRow
        key={key}
        conversation={chat}
        projectLabel={layout.parents.get(chat.id)?.label}
        nativeBackdrop={nativeBackdrop}
        pinned={isPinned}
        selected={selected.has(chat.id)}
        nested={nested}
        showProject={!!activity.view}
        actions={() => actions.chatMenu(batch(chat))}
        rename={() => actions.rename(chat)}
        archive={() => actions.archive([chat])}
        pin={() => actions.pin([key], !isPinned)}
        drag={bind({
          section,
          chat,
          group: nested ? layout.parents.get(chat.id) : undefined,
          before: key
        })}
        onOpenConversation={(id, event) => {
          const from =
            anchor.current && layout.visibleIds[anchor.current.index] === anchor.current.id
              ? anchor.current.index
              : layout.visibleIds.findIndex((i) => i === active?.id)
          if (event.shiftKey && from >= 0 && from < layout.visibleIds.length) {
            setSelection(selectedRange(layout.visibleIds, from, index))
            return
          }
          anchor.current = { id, index }
          open(id)
        }}
      />
    )
  }
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col gap-3 [&_[data-drop=true]]:bg-primary/10 [&_[data-drop=true]]:ring-1 [&_[data-drop=true]]:ring-inset [&_[data-drop=true]]:ring-primary/50 [&_[data-dragging=true]]:opacity-50">
      <div className="absolute top-2 right-12 z-30 flex h-8 items-center gap-2 [-webkit-app-region:no-drag]">
        <ActivityButton activity={activity} toggle={toggleActivity} />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="size-7 rounded-full text-muted-foreground"
          aria-label="搜索"
          title="搜索"
          onClick={() => setSearch('chats')}
        >
          <Search strokeWidth={1.6} />
        </Button>
      </div>
      <SidebarPrimaryActions
        nativeBackdrop={nativeBackdrop}
        onNewChat={() => start()}
        onOpenPlugins={onOpenPlugins}
        pluginsActive={pluginsActive}
      />
      <span className="sr-only" aria-live="polite">
        {selected.size ? '已选择 ' + selected.size + ' 条会话' : ''}
      </span>
      <ScrollArea
        key={activity.view ? 'activity' : 'standard'}
        className="min-h-0 w-full min-w-0 flex-1"
        aria-label="项目和会话"
      >
        <div ref={rail} className="w-full min-w-0 space-y-3 px-2 pb-3">
          {state.state.error && !emptyPriority && (
            <div
              role="status"
              className="mx-2 flex items-center justify-between gap-2 text-xs text-muted-foreground"
            >
              <span>{state.state.conversations.length ? '部分会话未能加载' : '未能加载会话'}</span>
              <Button variant="ghost" size="xs" onClick={() => run(state.refresh)}>
                重试
              </Button>
            </div>
          )}
          {activity.view ? (
            <ActivityList
              activity={activity}
              state={state}
              actions={actions}
              layout={layout}
              row={row}
            />
          ) : (
            layout.rows.map(({ section, blocks }) => (
              <SidebarChatsSection
                key={section.id}
                section={section}
                loading={!state.state.loaded && !state.state.error}
                toggle={() =>
                  run(() =>
                    state.setPreferences({
                      collapse: { sectionId: section.id, collapsed: !section.collapsed }
                    })
                  )
                }
                actions={actions.sectionMenuActions(section)}
                drag={bind({ section })}
                addProject={section.id === 'projects' ? () => actions.setProject('new') : undefined}
                addChat={
                  section.id === 'recent' || section.custom
                    ? () =>
                        start(
                          { projectKind: 'projectless' },
                          section.custom ? section.id : undefined
                        )
                    : undefined
                }
                expanded={expanded.includes(section.id)}
                expand={() => expand(section.id)}
              >
                {blocks.map(({ item, chats, more }) => {
                  const g = item.group
                  if (!g) return row(item.chat, section)
                  return (
                    <ProjectGroupRow
                      key={g.id}
                      group={g}
                      state={projectState.state}
                      actions={actions.projectMenu(g)}
                      toggle={() => actions.toggleGroup(g)}
                      pinned={pinned.has(g.id)}
                      start={() => start(g.selection)}
                      drag={bind({ section, group: g, before: g.id })}
                    >
                      {chats.length === 0 ? (
                        <div className="py-1.5 pl-8 text-sm text-muted-foreground">暂无会话</div>
                      ) : (
                        chats.map((chat) => row(chat, section, true))
                      )}
                      {more && (
                        <MoreRows
                          nested
                          expanded={expanded.includes(g.id)}
                          toggle={() => expand(g.id)}
                        />
                      )}
                    </ProjectGroupRow>
                  )
                })}
              </SidebarChatsSection>
            ))
          )}
        </div>
      </ScrollArea>
      {search && (
        <ConversationSearchDialog
          open
          onOpenChange={(show) => {
            if (!show) setSearch(undefined)
          }}
          projectState={projectState.state}
          conversationState={{
            ...state,
            openConversation: (input) => openSearchResult(input.conversationId)
          }}
          pinnedConversationIds={layout.pinnedChats}
          commands={commands}
          conversationsFirst={chatsFirst}
        />
      )}
      {project && (
        <ProjectManagementDialog
          projectState={projectState}
          onRemove={actions.removeProject}
          selection={project === 'new' ? undefined : project}
          onClose={() => actions.setProject(undefined)}
          onCreated={(selection) => onNewChat(selection)}
        />
      )}
      {prompt && (
        <SidebarPrompt
          key={prompt.title}
          prompt={prompt}
          close={() =>
            actions.setPrompt((existing) => (existing === prompt ? undefined : existing))
          }
        />
      )}
      <div className="shrink-0 px-2 pb-2 [-webkit-app-region:no-drag]">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              variant="ghost"
              className="h-11 w-full justify-start gap-2 rounded-xl px-3"
              aria-label={name + '，用户菜单'}
            >
              <Avatar className="size-7">
                <AvatarFallback className="bg-primary text-xs font-medium text-primary-foreground">
                  {initials}
                </AvatarFallback>
              </Avatar>
              <span className="truncate">{name}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            align="start"
            sideOffset={6}
            className="w-(--radix-dropdown-menu-trigger-width) rounded-xl p-1.5"
          >
            <DropdownMenuItem
              className="rounded-lg py-2"
              onSelect={() => onOpenSettings?.('browser')}
            >
              <SettingsIcon />
              设置
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
