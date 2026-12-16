import { Checkbox } from '@/components/ui/checkbox'
import { SiteRuleFields } from './BrowserRuleFields'
import { BrowserPreferencesContext, lockMessages, mergeSettings } from './useBrowserSettings'
import { useCallback, useContext, useEffect, useRef, useState } from 'react'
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
  records,
  view,
  canAttach,
  onBackground,
  onAnnotate,
  onNavigate,
  onRevoke,
  onRevokeSite
}:
  | (Props & { records?: never })
  | (Partial<Props> & {
      records: '历史' | '下载'
      onNavigate: (url: string) => void
    })): React.JSX.Element {
  const { changed, open: settingsOpen } = useContext(BrowserPreferencesContext)
  const [selected, setSelected] = useState<string[]>([])
  const [section, setSection] = useState<'设置' | '历史' | '下载'>(records ?? '设置')
  const [settings, setSettings] = useState<BrowserSettings>()
  const [page, setPage] = useState(0)
  const [query, setQuery] = useState('')
  const [screenshot, setScreenshot] = useState(true)
  const [error, setError] = useState(false)
  const latestRequest = useRef(0)
  const manage = useCallback(
    (command: BrowserManage['command'], rollback?: BrowserSettings): void => {
      const request = ++latestRequest.current
      void window.desktopApp.workspace.browser.manage({ version: 1, command }).then(
        (result) => {
          if (request !== latestRequest.current) return
          setError(false)
          setSettings((previous) => mergeSettings(previous, result))
          if (command.action !== 'list') changed(result)
          if (command.action === 'removeVisits' || command.action === 'clearHistory')
            setSelected([])
        },
        () => {
          if (request !== latestRequest.current) return
          setError(true)
          if (rollback) setSettings(rollback)
        }
      )
    },
    [changed]
  )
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
    if (settingsOpen && !records) return
    const load = (): void =>
      manage(
        section === '设置' ? { action: 'preferences', includePolicy: true } : { action: 'list' }
      )
    load()
    return window.desktopApp.workspace.browser.onSettingsChanged?.(load)
  }, [section, manage, settingsOpen, records])
  const history = settings?.history.filter((item) =>
    (item.title + ' ' + item.url).toLowerCase().includes(query.trim().toLowerCase())
  )
  const rules = settings?.siteRules
  const currentOrigin =
    view?.url && view.url !== 'about:blank' ? new URL(view.url).origin : undefined
  const pageSize = 20
  const lastPage = Math.max(0, Math.ceil((history?.length ?? 0) / pageSize) - 1)
  const currentPage = Math.min(page, lastPage)
  return (
    <section
      aria-label="浏览器管理"
      className={
        records
          ? 'space-y-3 text-sm'
          : 'max-h-[55%] shrink-0 space-y-2 overflow-auto border-b bg-background p-3 text-xs'
      }
    >
      {!records && (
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
      )}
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
                !canAttach ||
                !view?.documentId ||
                view.controlled ||
                view.annotationBlocked ||
                view.url === 'about:blank'
              }
              onClick={() => onAnnotate?.(screenshot)}
            >
              {view?.annotationBlocked ? '此站点不支持批注' : '批注网页'}
            </Button>
          </div>
          <label className="flex items-center gap-2">
            <Checkbox
              checked={screenshot}
              disabled={
                !canAttach ||
                !view?.documentId ||
                view.controlled ||
                view.annotationBlocked ||
                view.url === 'about:blank'
              }
              onCheckedChange={(checked) => setScreenshot(checked === true)}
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
              <Checkbox
                checked={settings.historyEnabled}
                onCheckedChange={(checked) => changeHistory('history', checked === true)}
              />
              记录浏览历史（最近 {settings.historyLimit} 条）
            </label>
          )}
          {settings && (
            <label className="flex items-center gap-2">
              <Checkbox
                checked={settings.historyLimit === 500}
                disabled={!settings.historyEnabled}
                onCheckedChange={(checked) =>
                  manage({ action: 'historyLimit', limit: checked ? 500 : 100 })
                }
              />
              保留最近 500 条记录，关闭后仅保留最近 100 条
            </label>
          )}
          {settings && (
            <label className="flex items-center gap-2">
              <Checkbox
                checked={
                  settings.historyAccess &&
                  !settings.policy?.history &&
                  !!rules?.preferences.enabled
                }
                disabled={
                  !settings.historyEnabled ||
                  !!settings.policy?.history ||
                  !rules?.preferences.enabled
                }
                onCheckedChange={(checked) => changeHistory('historyAccess', checked === true)}
              />
              允许 AI 申请查询本窗口的浏览历史（每次确认）
              {settings.policy?.history && (
                <span className="text-muted-foreground">
                  {lockMessages[settings.policy.history]}
                </span>
              )}
            </label>
          )}
          {rules && <SiteRuleFields rules={rules} currentOrigin={currentOrigin} manage={manage} />}
          <div className="flex flex-wrap items-center gap-1">
            <span>当前页面权限</span>
            {!view?.permissions?.length && <span className="text-muted-foreground">未授权</span>}
            {view?.permissions?.map((permission) => (
              <Button
                type="button"
                key={permission}
                size="sm"
                variant="outline"
                onClick={() => onRevoke?.(permission)}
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
              onChange={(e) => {
                setPage(0)
                setQuery(e.target.value)
              }}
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
          {selected.length > 0 && (
            <Button
              variant="secondary"
              size="sm"
              onClick={() => manage({ action: 'removeVisits', urls: selected })}
            >
              删除所选（{selected.length}）
            </Button>
          )}
          {!history?.length && <p className="text-muted-foreground">没有匹配的历史记录</p>}
          {history?.slice(currentPage * pageSize, (currentPage + 1) * pageSize).map((item) => (
            <div key={item.url} className="flex items-center gap-2">
              <Checkbox
                aria-label={'选择 ' + item.url}
                checked={selected.includes(item.url)}
                onCheckedChange={(value) =>
                  setSelected((prev) =>
                    value ? [...prev, item.url] : prev.filter((url) => url !== item.url)
                  )
                }
              />
              <Button
                variant="ghost"
                type="button"
                className="grid h-auto min-w-0 flex-1 justify-stretch gap-0 rounded p-1 text-left"
                onClick={() => onNavigate(item.url)}
              >
                <span className="block truncate">{item.title}</span>
                <span className="block truncate text-muted-foreground">{item.url}</span>
                {item.dateVisited && (
                  <span className="text-xs text-muted-foreground">
                    {new Date(item.dateVisited).toLocaleString()}
                  </span>
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                aria-label="删除这条历史记录"
                title={item.url}
                onClick={() => manage({ action: 'removeHistory', url: item.url })}
              >
                删除
              </Button>
            </div>
          ))}
          {lastPage > 0 && (
            <div className="flex items-center justify-between">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={!currentPage}
                onClick={() => setPage(currentPage - 1)}
              >
                上一页
              </Button>
              <span>
                {currentPage + 1} / {lastPage + 1}
              </span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={currentPage === lastPage}
                onClick={() => setPage(currentPage + 1)}
              >
                下一页
              </Button>
            </div>
          )}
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
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => manage({ action: 'clearData', categories: ['downloads'] })}
          >
            清空下载记录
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
