import { useContext } from 'react'
import { SettingsIcon } from 'lucide-react'
import { useAccountSession } from '../auth/AccountSessionContext'
import { BrowserPreferencesContext } from '@/components/right-workspace/browser/useBrowserSettings'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import type { ProjectStateController } from '../projects/useProjectState'
import { ScrollArea } from '../components/ui/scroll-area'
import { buildSidebarViewModel } from './sidebarModel'
import { SidebarChatsSection } from './SidebarChatsSection'
import { SidebarPrimaryActions } from './SidebarPrimaryActions'
import { SidebarProjectsSection } from './SidebarProjectsSection'
import type { ConversationStateController } from './useConversationState'

export function SidebarRoot({
  nativeBackdrop,
  projectState,
  conversationState,
  onNewChat,
  onOpenConversation,
  onOpenPlugins,
  pluginsActive = false
}: {
  nativeBackdrop: boolean
  projectState: ProjectStateController
  conversationState: ConversationStateController
  onNewChat: () => void
  onOpenConversation?: (conversationId: string) => void
  onOpenPlugins?: () => void
  pluginsActive?: boolean
}): React.JSX.Element {
  const name = useAccountSession()?.displayName?.trim() || '本地用户'
  const initials = name
    .split(/\s+/)
    .map((word) => Array.from(word)[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
  const settings = useContext(BrowserPreferencesContext)
  const startQuickChat = async (): Promise<void> => {
    await projectState.selectProject({ projectKind: 'projectless' })
    onNewChat()
  }

  const model = buildSidebarViewModel({
    projectState: projectState.state,
    conversations: conversationState.state.conversations,
    preferences: conversationState.preferences
  })

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col gap-3">
      <SidebarPrimaryActions
        nativeBackdrop={nativeBackdrop}
        onNewChat={onNewChat}
        onOpenPlugins={onOpenPlugins}
        pluginsActive={pluginsActive}
      />
      <ScrollArea className="min-h-0 w-full min-w-0 flex-1" aria-label="Projects and quick chats">
        <div className="w-full min-w-0 space-y-3 px-3 pb-3 pt-0">
          <SidebarProjectsSection
            groups={model.projectGroups}
            nativeBackdrop={nativeBackdrop}
            projectState={projectState}
            conversationState={conversationState}
            onNewChat={onNewChat}
            onOpenConversation={onOpenConversation}
          />
          <SidebarChatsSection
            quickChats={model.quickChats}
            chronologicalChats={model.chronologicalChats}
            showChronological={model.preferences.organizeMode === 'chronological'}
            nativeBackdrop={nativeBackdrop}
            conversationState={conversationState}
            onNewQuickChat={() => void startQuickChat()}
            onOpenConversation={onOpenConversation}
          />
        </div>
      </ScrollArea>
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
            <DropdownMenuItem className="rounded-lg py-2" onSelect={() => settings.setOpen(true)}>
              <SettingsIcon />
              设置
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </div>
  )
}
