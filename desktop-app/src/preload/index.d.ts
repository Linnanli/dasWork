import type {
  DesktopCodexApi,
  DesktopCodexChatApi,
  DesktopCodexFollowUpApi,
  DesktopComposerContextApi,
  DesktopConversationsApi,
  DesktopGitApi,
  DesktopProjectsApi
} from '../shared/codexIpcApi'
import type { DesktopRightWorkspaceApi } from '../shared/rightWorkspaceApi'
import type { DesktopNativeContextMenuApi } from '../shared/nativeContextMenuApi'
import type { PluginPagesApi } from '../shared/pluginPages'
import type { DesktopPluginCenterApi } from '../shared/pluginCenterApi'
import type { DesktopEnterpriseAuthApi } from '../shared/enterpriseAuthApi'
import type { DesktopConversationActions } from '../shared/conversationActions'

export type DesktopAppApi = {
  enterprise: DesktopEnterpriseAuthApi
  environment: {
    platform: NodeJS.Platform
  }
  codex: DesktopCodexApi
  chat: DesktopCodexChatApi
  composerContext: DesktopComposerContextApi
  pluginPages?: PluginPagesApi
  plugins: DesktopPluginCenterApi
  projects: DesktopProjectsApi
  conversations: DesktopConversationsApi
  conversationActions: DesktopConversationActions
  followUps: DesktopCodexFollowUpApi
  git: DesktopGitApi
  nativeContextMenu: DesktopNativeContextMenuApi
  workspace: DesktopRightWorkspaceApi
}

declare global {
  interface Window {
    desktopApp: DesktopAppApi
  }
}
