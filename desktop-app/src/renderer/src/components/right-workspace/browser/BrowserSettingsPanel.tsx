import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type {
  BrowserManage,
  BrowserPermission,
  BrowserSettings,
  BrowserWorkspaceViewSnapshot
} from '../../../../../shared/browserWorkspaceApi'

import { permissionNames } from './browserReferenceContext'

type Props = {
  view?: BrowserWorkspaceViewSnapshot
  canAttach: boolean
  onBackground(): void
  onAnnotate(screenshot: boolean): void
  onNavigate(url: string): void
  onRevoke(permission: BrowserPermission): void
  onRevokeSite(): void
}

export function BrowserSettingsPanel({
  view,
  canAttach,
  onBackground,
  onAnnotate,
  onNavigate,
  onRevoke,
  onRevokeSite
}: Props): React.JSX.Element {
  const [section, setSection] = useState<'设置' | '历史' | '下载'>('设置')
  const [settings, setSettings] = useState<BrowserSettings>()
  const [query, setQuery] = useState('')
  const [screenshot, setScreenshot] = useState(false)
  const [error, setError] = useState(false)
  const latestRequest = useRef(0)
  const manage = (command: BrowserManage['command'], rollback?: BrowserSettings): void => {
    const request = ++latestRequest.current
    void window.desktopApp.workspace.browser.manage({ version: 1, command }).then(
      (result) => {
        if (request !== latestRequest.current) return
        setError(false)
        setSettings(result)
      },
      () => {
        if (request !== latestRequest.current) return
        setError(true)
        if (rollback) setSettings(rollback)
      }
    )
  }
  const changeHistory = (action: 'history' | 'historyAccess', enabled: boolean): void => {
    if (!settings) return
    setSettings(
      action === 'history'
        ? { ...settings, historyEnabled: enabled, historyAccess: enabled && settings.historyAccess }
        : { ...settings, historyAccess: enabled }
    )
    manage({ action, enabled }, settings)
  }
  useEffect(() => {
    manage({ action: 'list' })
  }, [section])
  const history = settings?.history.filter((item) =>
    (item.title + ' ' + item.url).toLowerCase().includes(query.trim().toLowerCase())
  )
  return (
    <section
      aria-label="浏览器管理"
      className="max-h-[55%] shrink-0 space-y-2 overflow-auto border-b bg-background p-3 text-xs"
    >
      <div className="flex gap-1">
        {(['设置', '历史', '下载'] as const).map((label) => (
          <Button
            type="button"
            key={label}
            size="sm"
            variant={label === section ? 'secondary' : 'ghost'}
            aria-pressed={section === label}
            onClick={() => setSection(label)}
          >
            {label}
          </Button>
        ))}
      </div>
      {error && <p role="alert">浏览器记录暂不可用。</p>}
      {section === '设置' && (
        <>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={!canAttach}
              onClick={onBackground}
            >
              后台查询此地址
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={
                !canAttach || !view?.documentId || view.controlled || view.url === 'about:blank'
              }
              onClick={() => onAnnotate(screenshot)}
            >
              批注网页
            </Button>
          </div>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={screenshot}
              disabled={
                !canAttach || !view?.documentId || view.controlled || view.url === 'about:blank'
              }
              onChange={(event) => setScreenshot(event.target.checked)}
            />
            这次批注附上选区截图，发送前预览
          </label>
          <p className="text-muted-foreground">
            AI
            可以查找当前对话中的标签页。引用标签页或指定后台地址后，站点策略决定能否访问，授权仅限本轮或本对话。
          </p>
          <p className="text-muted-foreground">
            同一账号的标签共享站点登录。历史和下载仅在当前窗口保留。AI 不能查看下载列表。
          </p>
          {view?.siteAllowed && view.documentId && (
            <Button type="button" variant="outline" size="sm" onClick={onRevokeSite}>
              停止允许 AI 访问此站点
            </Button>
          )}
          {settings && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.historyEnabled}
                onChange={(e) => changeHistory('history', e.target.checked)}
              />
              记录浏览历史（最近 100 条）
            </label>
          )}
          {settings && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={settings.historyAccess}
                disabled={!settings.historyEnabled}
                onChange={(e) => changeHistory('historyAccess', e.target.checked)}
              />
              允许 AI 申请查询本窗口的浏览历史（每次确认）
            </label>
          )}
          <div className="flex flex-wrap items-center gap-1">
            <span>当前页面权限</span>
            {!view?.permissions?.length && <span className="text-muted-foreground">未授权</span>}
            {view?.permissions?.map((permission) => (
              <Button
                type="button"
                key={permission}
                size="sm"
                variant="outline"
                onClick={() => onRevoke(permission)}
              >
                撤销{permissionNames[permission]}
              </Button>
            ))}
          </div>
          {view?.documentId && view.url !== 'about:blank' && (
            <p className="break-all text-muted-foreground">
              {new URL(view.url).origin} 的通知和位置权限只对当前页面生效，刷新或离开后需重新允许。
            </p>
          )}
        </>
      )}
      {section === '历史' && (
        <>
          <div className="flex items-center gap-2">
            <Input
              className="h-8"
              placeholder="搜索历史"
              aria-label="搜索历史"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => manage({ action: 'clearHistory' })}
            >
              清除历史
            </Button>
          </div>
          {!history?.length && <p className="text-muted-foreground">没有匹配的历史记录</p>}
          {history?.map((item) => (
            <button
              type="button"
              key={item.url}
              className="block w-full rounded p-1 text-left hover:bg-muted"
              onClick={() => onNavigate(item.url)}
            >
              <span className="block truncate">{item.title}</span>
              <span className="block truncate text-muted-foreground">{item.url}</span>
            </button>
          ))}
        </>
      )}
      {section === '下载' && (
        <>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => manage({ action: 'list' })}
          >
            刷新下载列表
          </Button>
          {!settings?.downloads.length && <p className="text-muted-foreground">暂无下载</p>}
          {settings?.downloads.map((item) => (
            <div key={item.id} className="space-y-1">
              <p className="truncate">{item.name}</p>
              <span>
                {
                  {
                    completed: '已完成',
                    cancelled: '已取消',
                    interrupted: '失败',
                    progressing: '下载中'
                  }[item.state]
                }{' '}
                · {item.received} / {item.total > 0 ? item.total : '未知'} 字节 {item.reason}
              </span>
              {item.state === 'progressing' && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => manage({ action: 'cancelDownload', id: item.id })}
                >
                  取消下载
                </Button>
              )}
            </div>
          ))}
        </>
      )}
    </section>
  )
}
