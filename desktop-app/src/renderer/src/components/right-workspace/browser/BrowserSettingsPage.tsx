import { useState } from 'react'
import {
  ArrowLeftIcon,
  AppWindowIcon,
  SearchIcon,
  PanelTopIcon,
  MousePointer2Icon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogHeader,
  DialogFooter
} from '@/components/ui/dialog'
import { FieldGroup, FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { BrowserSettingsPanel } from './BrowserSettingsPanel'
import { AiRuleFields, Choice, Row, SiteRuleFields } from './BrowserRuleFields'
import {
  lockMessages,
  type Command,
  type Manage,
  type useBrowserSettings
} from './useBrowserSettings'

type Props = ReturnType<typeof useBrowserSettings> & {
  onReturn(): void
  onNavigate(url: string): void
}
type Category = Extract<Command, { action: 'clearData' }>['categories'][number]
const categories: Record<Category, string> = {
  history: '本窗口的浏览历史',
  downloads: '本窗口的下载记录（保留文件和进行中的下载）',
  sites: '网站数据与 Cookie（将退出已登录的网站）',
  cache: '缓存的图片和文件'
}
const destinations = { system: '默认浏览器', internal: 'DasWork' }
function ClearData({ manage }: { manage: Manage }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [selection, setSelection] = useState<Category[]>([])
  const all = Object.keys(categories) as Category[]
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => {
          setSelection([])
          setOpen(true)
        }}
      >
        清除浏览数据
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>清除浏览数据</DialogTitle>
          <DialogDescription>
            网站数据和缓存由本机同一账号的所有窗口共享。清除不会退出 DasWork。
          </DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={
              selection.length === all.length ? true : selection.length ? 'indeterminate' : false
            }
            onCheckedChange={(v) => setSelection(v ? all : [])}
          />
          全部选择
        </label>
        {all.map((key) => (
          <label className="flex items-center gap-2 text-sm" key={key}>
            <Checkbox
              checked={selection.includes(key)}
              onCheckedChange={(v) =>
                setSelection((prev) => (v ? [...prev, key] : prev.filter((item) => item !== key)))
              }
            />
            {categories[key]}
          </label>
        ))}
        <DialogFooter>
          <Button variant="ghost" onClick={() => setOpen(false)}>
            取消
          </Button>
          <Button
            variant="destructive"
            disabled={!selection.length}
            onClick={() => {
              manage({ action: 'clearData', categories: selection })
              setOpen(false)
            }}
          >
            确认清除
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function Group({
  title,
  children
}: {
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="mt-10 text-sm">
      <h3 className="mb-2 text-base font-medium">{title}</h3>
      <FieldGroup className="gap-0 divide-y border-t [&>p]:py-3">{children}</FieldGroup>
    </section>
  )
}
export function BrowserSettingsPage({
  settings,
  manage,
  error,
  onReturn,
  onNavigate
}: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [records, setRecords] = useState<'历史' | '下载'>()
  const rules = settings?.siteRules
  const prefs = rules?.preferences
  const policy = settings?.policy
  const matches =
    '集成 浏览器 browser 常规 网站权限 地址 url 网页 链接 浏览数据 历史 下载 批注 截图 通知 位置 ai 受限站点 上传'.includes(
      query.trim().toLowerCase()
    )
  const back = (): void => (records ? setRecords(undefined) : onReturn())
  return (
    <Dialog
      open
      onOpenChange={(value) => {
        if (!value) back()
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none border-none p-0 sm:max-w-none sm:flex-row"
      >
        <aside className="flex shrink-0 flex-col gap-3 border-b bg-muted/50 px-3 pt-10 pb-2 sm:w-[clamp(11rem,21vw,17rem)] sm:border-r sm:border-b-0">
          <div className="absolute inset-x-0 top-0 h-9 [-webkit-app-region:drag]" />
          <Button variant="ghost" className="self-start" onClick={onReturn}>
            <ArrowLeftIcon />
            返回应用
          </Button>
          <div className="relative">
            <SearchIcon className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
            <Input
              aria-label="搜索设置"
              placeholder="搜索"
              className="rounded-full pl-9"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <nav className="flex items-center gap-1 sm:mt-3 sm:block" aria-label="设置导航">
            {matches ? (
              <>
                <h2 className="px-3 py-2 text-xs font-medium text-muted-foreground">集成</h2>
                <Button
                  variant="secondary"
                  className="justify-start rounded-lg bg-foreground/10 shadow-none sm:w-full"
                  aria-current="page"
                  onClick={() => setRecords(undefined)}
                >
                  <AppWindowIcon />
                  浏览器
                </Button>
              </>
            ) : (
              <p className="p-2 text-sm text-muted-foreground">没有匹配的设置</p>
            )}
          </nav>
        </aside>
        <ScrollArea key={records ?? 'general'} className="min-h-0 min-w-0 flex-1">
          <div className="mx-auto max-w-[52rem] px-5 pt-6 pb-16 sm:px-8 sm:pt-16 lg:pt-24">
            {records && (
              <Button size="sm" variant="ghost" className="mb-4" onClick={back}>
                <ArrowLeftIcon />
                浏览器
              </Button>
            )}
            <DialogTitle className="text-2xl font-medium">
              {records ? (records === '历史' ? '浏览历史记录' : '下载记录') : '浏览器'}
            </DialogTitle>
            <DialogDescription className="mt-2 mb-8">
              {records ? '仅保留本窗口的最近记录。' : '管理内置浏览器偏好和网站访问权限。'}
            </DialogDescription>
            {error && (
              <FieldError role="alert" className="sticky top-0 z-10 bg-background py-2">
                {error}
              </FieldError>
            )}
            {records ? (
              <BrowserSettingsPanel records={records} onNavigate={onNavigate} />
            ) : rules && prefs && settings ? (
              <>
                <div className="flex items-center gap-4">
                  <div className="relative">
                    <PanelTopIcon className="size-9" />
                    <MousePointer2Icon className="absolute -right-1 -bottom-1 size-5 fill-background" />
                  </div>
                  <div className="flex-1">
                    <Row
                      label="浏览器"
                      hint={
                        policy?.control ? lockMessages[policy.control] : '允许 AI 控制内置浏览器'
                      }
                    >
                      <Switch
                        aria-label="允许 AI 控制内置浏览器"
                        disabled={!policy || !!policy.control}
                        checked={prefs.enabled && !policy?.control}
                        onCheckedChange={(enabled) =>
                          manage({ action: 'preference', patch: { enabled } })
                        }
                      />
                    </Row>
                  </div>
                </div>
                <Group title="常规">
                  <Row label="网页 URL 和链接打开位置">
                    <Choice
                      label="网页 URL 和链接打开位置"
                      items={destinations}
                      value={prefs.webTarget}
                      change={(webTarget) => manage({ action: 'preference', patch: { webTarget } })}
                    />
                  </Row>
                  <Row label="本地 URL 打开位置" hint="本地开发站点默认打开位置">
                    <Choice
                      label="本地 URL 打开位置"
                      items={destinations}
                      value={prefs.localTarget}
                      change={(localTarget) =>
                        manage({ action: 'preference', patch: { localTarget } })
                      }
                    />
                  </Row>
                  <Row label="显示完整 URL" hint="在地址栏中显示路径、查询参数和片段">
                    <Switch
                      aria-label="显示完整 URL"
                      checked={prefs.fullUrl}
                      onCheckedChange={(fullUrl) =>
                        manage({ action: 'preference', patch: { fullUrl } })
                      }
                    />
                  </Row>
                  <Row label="浏览数据" hint="清除浏览历史记录、网站数据、缓存和下载记录">
                    <ClearData manage={manage} />
                  </Row>
                  <Row label="浏览历史记录" hint="查看和管理本窗口访问过的页面">
                    <Button variant="secondary" size="sm" onClick={() => setRecords('历史')}>
                      管理
                    </Button>
                  </Row>
                  <Row
                    label="批注截图"
                    hint="截图有助于 AI 理解批注，也会增加用量。发送前可以移除截图。"
                  >
                    <Choice
                      label="批注截图"
                      items={{ always: '始终包含', drag: '仅拖选时' }}
                      value={prefs.screenshots}
                      change={(screenshots) =>
                        manage({ action: 'preference', patch: { screenshots } })
                      }
                    />
                  </Row>
                </Group>
                <Group title="下载">
                  <Row label="下载位置" hint={settings.directoryName ?? '系统默认下载目录'}>
                    <div className="flex gap-2">
                      {settings.directoryName && (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => manage({ action: 'directory', reset: true })}
                        >
                          恢复默认
                        </Button>
                      )}
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => manage({ action: 'directory', reset: false })}
                      >
                        更改
                      </Button>
                    </div>
                  </Row>
                  <Row
                    label="每次询问保存位置"
                    hint="仅适用于手动下载。AI 获准下载的媒体将直接保存到下载目录，并获得文件路径。"
                  >
                    <Switch
                      aria-label="每次询问保存位置"
                      checked={prefs.askLocation}
                      onCheckedChange={(askLocation) =>
                        manage({ action: 'preference', patch: { askLocation } })
                      }
                    />
                  </Row>
                  <Row label="下载记录">
                    <Button variant="secondary" size="sm" onClick={() => setRecords('下载')}>
                      查看下载
                    </Button>
                  </Row>
                </Group>
                <Group title="网站权限">
                  <SiteRuleFields full rules={rules} manage={manage} />
                </Group>
                <Group title="AI 网站访问权限">
                  {policy ? (
                    <AiRuleFields rules={rules} manage={manage} policy={policy} />
                  ) : (
                    <p>正在读取网站权限…</p>
                  )}
                </Group>
                <Group title="浏览历史">
                  <Row
                    label="记录浏览历史"
                    hint={'本窗口保留最近 ' + settings.historyLimit + ' 条记录'}
                  >
                    <Switch
                      aria-label="记录浏览历史"
                      checked={settings.historyEnabled}
                      onCheckedChange={(enabled) => manage({ action: 'history', enabled })}
                    />
                  </Row>
                  <Row label="保留记录数">
                    <Choice
                      label="保留记录数"
                      items={{ '100': '100 条', '500': '500 条' }}
                      value={settings.historyLimit === 500 ? '500' : '100'}
                      change={(key) =>
                        manage({ action: 'historyLimit', limit: key === '500' ? 500 : 100 })
                      }
                    />
                  </Row>
                  <Row
                    label="允许 AI 申请查询历史"
                    hint={
                      policy?.history ? lockMessages[policy.history] : '每次查询都需要单独确认。'
                    }
                  >
                    <Switch
                      aria-label="允许 AI 申请查询历史"
                      disabled={
                        !policy || !!policy.history || !settings.historyEnabled || !prefs.enabled
                      }
                      checked={
                        settings.historyAccess && !!policy && !policy.history && prefs.enabled
                      }
                      onCheckedChange={(enabled) => manage({ action: 'historyAccess', enabled })}
                    />
                  </Row>
                </Group>
              </>
            ) : (
              !error && <p className="text-sm text-muted-foreground">正在读取浏览器设置…</p>
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
