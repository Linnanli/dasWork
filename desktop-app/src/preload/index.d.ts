import type { DesktopEnterpriseChatApi } from '../shared/enterpriseChatApi'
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
import type { DesktopPluginCenterApi } from '../shared/pluginCenterApi'
import type { DesktopEnterpriseAuthApi } from '../shared/enterpriseAuthApi'
import type { DesktopEnterpriseTaskApi } from '../shared/enterpriseTaskApi'
import type { DesktopEnterpriseCatalogApi } from '../shared/enterpriseCatalogApi'

export type DesktopAppApi = {
  enterpriseChat: DesktopEnterpriseChatApi
  enterpriseCatalog: DesktopEnterpriseCatalogApi
  enterpriseTasks: DesktopEnterpriseTaskApi
  enterprise: DesktopEnterpriseAuthApi
  environment: {
    platform: NodeJS.Platform
  }
  codex: DesktopCodexApi
  chat: DesktopCodexChatApi
  composerContext: DesktopComposerContextApi
  plugins: DesktopPluginCenterApi
  projects: DesktopProjectsApi
  conversations: DesktopConversationsApi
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
