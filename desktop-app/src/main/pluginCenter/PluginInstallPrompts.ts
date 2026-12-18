import type { HookMetadata } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/HookMetadata'
import type { Dialog } from 'electron'

export type PluginInstallReview = {
  name: string
  source: string
  version?: string
  action: 'install' | 'update' | 'uninstall'
  enableReview?: boolean
  accountLinked?: boolean
  programs?: string[]
  hasHooks?: boolean
  credentials?: boolean
  network?: boolean
  apps?: boolean
}

export type PluginInstallPrompts = {
  pickDirectory(): Promise<string | undefined>
  confirm(review: PluginInstallReview): Promise<boolean>
  confirmHooks?(pluginId: string, hooks: HookMetadata[]): Promise<boolean>
}

// Text from manifests is untrusted. Never include arguments, headers, environment values or URLs.
function label(value: string): string {
  return value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ')
    .trim()
    .slice(0, 150)
}

export function createPluginInstallPrompts(
  dialog: Pick<Dialog, 'showOpenDialog' | 'showMessageBox'>
): PluginInstallPrompts {
  return {
    async pickDirectory() {
      const selection = await dialog.showOpenDialog({
        title: '选择含 .codex-plugin/plugin.json 的插件目录',
        properties: ['openDirectory']
      })
      return selection.canceled ? undefined : selection.filePaths[0]
    },
    async confirmHooks(pluginId, hooks) {
      // Show the actual handlers in a native prompt, never in a renderer payload or log.
      // Quote control characters and direction overrides without changing the reviewed hash.
      const quote = (text: string): string =>
        JSON.stringify(text).replace(
          /[\p{Cf}\p{Zl}\p{Zp}]/gu,
          (c) => '\\u{' + c.codePointAt(0)?.toString(16) + '}'
        )
      const details = hooks.map((hook) =>
        [
          hook.eventName + (hook.matcher ? '　匹配 ' + quote(hook.matcher) : ''),
          hook.handlerType === 'command'
            ? '命令　' + quote(hook.command)
            : hook.handlerType === 'mcpTool'
              ? 'MCP 工具　' + quote(hook.server) + ' / ' + quote(hook.tool)
              : hook.handlerType + '　请先查看来源文件中的完整内容。',
          '来源　' + quote(hook.sourcePath),
          '摘要　' + hook.currentHash
        ].join('\n')
      )
      const result = await dialog.showMessageBox({
        type: 'warning',
        message: '信任“' + label(pluginId) + '”的 ' + hooks.length + ' 个事件钩子？',
        detail: [
          '钩子会在对应事件发生时自动运行，可能访问本机文件和网络。内容变更后需要重新确认。',
          ...details
        ].join('\n\n'),
        buttons: ['取消', '信任所选钩子'],
        defaultId: 0,
        cancelId: 0,
        noLink: true
      })
      return result.response === 1
    },
    async confirm(review) {
      const action =
        review.action === 'uninstall'
          ? '卸载'
          : review.action === 'update'
            ? '更新并启用'
            : '安装并启用'
      const detail = [
        '来源　' + label(review.source),
        review.version && '版本　' + label(review.version),
        review.accountLinked && '此操作会修改当前 Codex 账号的安装记录，可能同步到其他客户端。',
        review.action === 'update' && '将替换已安装的副本。此前停用的插件也会重新启用。',
        review.programs?.length && '本地程序　' + review.programs.map(label).join('、'),
        review.enableReview &&
          '将同时启用原包默认关闭的 Code Review 本地服务，支持打开 GitHub 拉取请求。',
        review.hasHooks && '包含事件钩子，是否运行由原生信任设置决定。',
        (review.programs?.length || review.hasHooks) &&
          '本地程序可能以当前用户权限访问文件和网络。仅在信任来源时继续。',
        review.credentials && '插件声明了环境变量或请求凭据。',
        review.network && '插件需要连接外部服务。',
        review.apps && '使用关联应用可能还需要单独授权。'
      ]
        .filter(Boolean)
        .join('\n')
      const answer = await dialog.showMessageBox({
        type: 'warning',
        message: action + '“' + label(review.name) + '”？',
        detail,
        buttons: ['取消', action],
        cancelId: 0,
        defaultId: 0,
        noLink: true
      })
      return answer.response === 1
    }
  }
}
