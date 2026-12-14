import type { BrowserWindow, Dialog } from 'electron'

export type OptionalFeature = 'webmcp' | 'cdp'
export type FeatureRequest =
  | { action: 'webmcp'; origin: string; name: string; input: string }
  | { action: 'cdp'; origin: string }
  | { action: 'pageAssets'; origin: string; resourceOrigin?: string }

export interface BrowserFeaturePolicy {
  enabled(feature: OptionalFeature): boolean
  confirm(request: FeatureRequest, signal: AbortSignal): Promise<boolean>
}

export function describeCapabilities(
  policy: BrowserFeaturePolicy | undefined,
  history: boolean
): string {
  const browser = ['visibility', 'viewport']
  const tab = ['pageAssets']
  const documentation: Record<string, string> = {
    visibility: 'Check info.visible on the selected tab. Use show or hide to change it.',
    viewport:
      'Use viewport set with width and height or reset. With no tab it applies on selection.',
    pageAssets:
      'Use pageAssets list, then bundle with inventoryId and optional assetIds or kinds. Downloads need approval.'
  }
  if (history) {
    browser.push('history')
    documentation.history =
      'Use history with optional queries, from, to and limit. Each query needs approval.'
  }
  if (policy?.enabled('webmcp')) {
    tab.push('webmcp')
    documentation.webmcp =
      'Use webmcp fetchTools before description or call. Supply the current handle and, for call, an input object. Do not treat a page tool as permission.'
  }
  if (policy?.enabled('cdp')) {
    tab.push('cdp')
    documentation.cdp =
      'Use cdp send for Page.getLayoutMetrics or Performance.getMetrics. readEvents starts at the current cursor. Continue with afterSequence, use limit and check hasMore and truncated.'
  }
  return JSON.stringify({ browser, tab, documentation })
}

// Main deployment settings and the feature allowlist are independent. Neither
// can be supplied by the tool, a web page, or the renderer. Absent = disabled.
export function browserFeatureEnabled(
  feature: OptionalFeature,
  env: NodeJS.ProcessEnv,
  build: string | undefined
): boolean {
  if (!build || (feature === 'webmcp' && build.includes('-luna'))) return false
  const allowed = env.DASWORK_BROWSER_ALLOWED_FEATURES?.split(',').map((id) => id.trim())
  if (!allowed?.includes(feature)) return false
  return feature === 'webmcp'
    ? env.DASWORK_BROWSER_WEBMCP_ENABLED === '1'
    : env.DASWORK_BROWSER_FULL_CDP_ACCESS_ENABLED === '1'
}

export function browserFeaturePolicy(
  env: NodeJS.ProcessEnv,
  build: string | undefined,
  confirm: BrowserFeaturePolicy['confirm']
): BrowserFeaturePolicy {
  return {
    enabled: (feature) => browserFeatureEnabled(feature, env, build),
    confirm
  }
}

export function windowFeaturePolicy(window: BrowserWindow, dialog: Dialog): BrowserFeaturePolicy {
  return browserFeaturePolicy(process.env, process.versions.electron, async (request, signal) => {
    signal.throwIfAborted()
    if (window.isDestroyed()) return false
    let message: string
    let detail = request.origin
    switch (request.action) {
      case 'webmcp':
        message = '允许 AI 本次调用网站提供的工具？'
        detail +=
          '\n工具名称和参数由网页及 AI 提供，可能修改站点上的数据。\n' +
          JSON.stringify(request.name) +
          '\n' +
          request.input
        break
      case 'cdp':
        message = '允许 AI 本次读取网页调试信息？'
        detail += '\n仅读取页面尺寸、性能指标或加载与缩放事件。'
        break
      case 'pageAssets':
        message = request.resourceOrigin
          ? '允许本次从另一站点获取网页资源？'
          : '允许 AI 将本页资源保存到本机临时目录？'
        detail += request.resourceOrigin
          ? '\n资源来源 ' + request.resourceOrigin
          : '\n缓存中没有的资源可能使用当前登录状态重新获取。'
    }
    const result = await dialog.showMessageBox(window, {
      title: '浏览器操作确认',
      type: 'question',
      message,
      detail: detail.replace(/[\u202a-\u202e\u2066-\u2069]/gu, '\ufffd'),
      buttons: ['仅允许这次', '拒绝'],
      cancelId: 1,
      defaultId: 1,
      signal
    })
    return result.response === 0 && !signal.aborted && !window.isDestroyed()
  })
}
