import * as React from 'react'
import {
  ArrowLeftIcon,
  BookOpenIcon,
  Building2Icon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  ImageIcon,
  Loader2Icon,
  PuzzleIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon
} from 'lucide-react'
import { toast } from 'sonner'
import type { DesktopPluginCenterApi } from '../../../../shared/pluginCenterApi'
import { MARKET_TAG_MAX_LENGTH } from '../../../../shared/enterpriseMarketApi'
import type {
  MarketActionInput,
  MarketCard,
  MarketDetail,
  MarketDetailResult,
  MarketKind,
  MarketListInput,
  MarketListResult,
  MarketLocal,
  MarketTarget
} from '../../../../shared/enterpriseMarketApi'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ScrollArea } from '@/components/ui/scroll-area'
import { PluginImage } from './PluginImage'
import { PluginCard } from './PluginCard'
import { PluginPromptCards } from './PluginDetailPage'
import { createPluginCenterRequestId } from './pluginCenterDataResource'

const labels: Record<MarketLocal['state'], string> = {
  enabled: '已启用',
  disabled: '已停用',
  checking: '等待许可核验',
  revoked: '已强制停用',
  unverified: '安装待核验'
}
const target = ({ name, type, itemId }: MarketTarget): MarketTarget => ({ name, type, itemId })
const icon = (item: MarketCard): { kind: string; value: string } | undefined =>
  item.icon ? { kind: 'url', value: item.icon } : undefined
const symbol = (type: MarketKind): React.JSX.Element =>
  type === 'PLUGIN' ? <PuzzleIcon className="size-5" /> : <BookOpenIcon className="size-5" />
type Props = {
  api: DesktopPluginCenterApi
  initialKind: MarketKind
  initialInstalled?: boolean
  onBack: (kind: MarketKind) => void
  openSettings: (item: MarketCard, installed: boolean) => void
  onExternal: (url: string) => void
  onPrompt: (item: MarketCard, prompt: string) => Promise<void>
}

function status(item: MarketCard): string {
  const { local } = item
  if (!local) return ''
  return [labels[local.state], local.updateAvailable ? '可更新' : ''].filter(Boolean).join(' · ')
}

export function EnterpriseMarketPage({
  api,
  initialKind,
  initialInstalled,
  onBack,
  onPrompt,
  onExternal,
  openSettings
}: Props): React.JSX.Element {
  const [input, setInput] = React.useState<MarketListInput>({
    version: 1,
    type: initialKind,
    installed: !!initialInstalled,
    page: 1,
    sort: 'updated_at',
    order: 'desc',
    query: '',
    tag: ''
  })
  const [search, setSearch] = React.useState('')
  const [selection, select] = React.useState<MarketTarget>()
  const [stamp, reload] = React.useReducer((n) => n + 1, 0)
  const [response, setResponse] = React.useState<{
    input: MarketListInput
    selection?: MarketTarget
    stamp: number
    data: MarketListResult | MarketDetailResult
  }>()
  const data =
    response?.input === input && response.selection === selection && response.stamp === stamp
      ? response.data
      : undefined
  const [pending, setPending] = React.useState(false)
  const [notice, setNotice] = React.useState('')
  const filter = (value: Partial<MarketListInput>): void => {
    setInput((old) => ({ ...old, page: 1, ...value }))
    select(undefined)
    setNotice('')
  }
  React.useEffect(() => {
    if (search.trim() === input.query) return
    const timer = window.setTimeout(
      () => setInput((old) => ({ ...old, query: search.trim(), page: 1 })),
      250
    )
    return () => window.clearTimeout(timer)
  }, [search, input.query])
  React.useEffect(() => {
    let timer: number | undefined
    const off = api.subscribeEnterpriseChanges(() => {
      window.clearTimeout(timer)
      timer = window.setTimeout(reload, 100)
    })
    return () => {
      off()
      window.clearTimeout(timer)
    }
  }, [api])
  React.useEffect(() => {
    const requestId = createPluginCenterRequestId()
    let current = true,
      done = false
    const accept = (data: MarketListResult | MarketDetailResult): void => {
      if (!current) return
      // The last row on a later page can disappear after a removal or an
      // administrator unlisting an item while this view is open.
      if (data.ok && 'items' in data && !data.items.length && input.page > 1) {
        setInput({ ...input, page: 1 })
        return
      }
      setResponse({ input, selection, stamp, data })
    }
    const call = selection
      ? api.getEnterpriseDetail({ version: 1, ...selection }, { requestId })
      : api.listEnterpriseMarket(input, { requestId })
    void call
      .then(accept, () => accept({ ok: false, message: '无法读取企业市场，请稍后重试。' }))
      .finally(() => {
        done = true
      })
    return () => {
      current = false
      if (!done) api.cancelRequest(requestId)
    }
  }, [api, input, selection, stamp])

  const detail = data?.ok && 'item' in data ? data.item : undefined
  const result = data?.ok && 'items' in data ? data : undefined
  const kind = input.type === 'PLUGIN' ? '插件' : '技能'
  const back = (): void => {
    setNotice('')
    if (selection) select(undefined)
    else onBack(input.type)
  }
  const act = async (request: MarketActionInput): Promise<void> => {
    if (pending) return
    setNotice('')
    setPending(true)
    try {
      const response = await api.changeEnterpriseItem(request)
      if (!response.ok) {
        setNotice(response.message)
        reload()
        return
      }
      if (response.cancelled) return
      toast.success(
        {
          install: '安装完成，下一轮起可用',
          enable: '已启用',
          disable: '已停用',
          remove: '已卸载'
        }[request.action]
      )
      if (request.action === 'remove') select(undefined)
      reload()
    } catch {
      setNotice('操作结果暂时无法确认，请刷新核对。')
    } finally {
      setPending(false)
    }
  }
  const localActions = (item: MarketCard): React.ReactNode => {
    const { local } = item
    if (!local) return null
    const run = (action: 'enable' | 'disable' | 'remove'): void => {
      void act({ version: 1, ...target(item), action, installationId: local.installationId })
    }
    return (
      <div className="flex flex-wrap items-center gap-1">
        {item.type === 'PLUGIN' && local.state === 'enabled' && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => openSettings(item, input.installed)}
            disabled={pending}
          >
            权限与设置
          </Button>
        )}
        {(local.state === 'enabled' || local.state === 'disabled') && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => run(local.state === 'enabled' ? 'disable' : 'enable')}
            disabled={pending}
          >
            {local.state === 'enabled' ? '停用' : '启用'}
          </Button>
        )}
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          title="卸载"
          aria-label={'卸载 ' + item.name}
          onClick={() => run('remove')}
          disabled={pending}
        >
          <Trash2Icon className="size-4" />
        </Button>
      </div>
    )
  }
  return (
    <main
      data-slot="enterprise-market"
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col bg-background text-foreground"
    >
      <header className="flex h-14 shrink-0 items-center gap-2 px-5">
        <Button
          size="icon-sm"
          type="button"
          variant="ghost"
          onClick={back}
          aria-label={selection ? '返回企业市场' : '返回插件中心'}
        >
          <ArrowLeftIcon className="size-4" />
        </Button>
        <Building2Icon className="size-4 text-muted-foreground" aria-hidden />
        <button
          type="button"
          onClick={() => {
            if (selection) back()
          }}
          className="shrink-0 text-sm font-medium"
        >
          企业市场
        </button>
        {selection && (
          <>
            <ChevronRightIcon className="size-4 text-muted-foreground" />
            <span className="truncate text-sm">{selection.name}</span>
          </>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label="刷新企业市场"
            onClick={() => reload()}
            disabled={!data || pending}
          >
            <RefreshCwIcon className="size-4" />
          </Button>
          <Button
            type="button"
            size="sm"
            variant={input.installed ? 'secondary' : 'ghost'}
            disabled={pending}
            onClick={() => {
              setSearch('')
              filter({ installed: !input.installed, query: '', tag: '' })
            }}
          >
            {input.installed ? '浏览市场' : selection ? '查看已安装' : '已安装'}
          </Button>
        </div>
      </header>
      <ScrollArea
        className="min-h-0 flex-1"
        key={selection?.itemId ?? input.type + input.page + input.installed}
      >
        <div className="mx-auto w-full max-w-3xl px-6 pt-5 pb-10">
          {!selection && (
            <>
              <h1 className="text-xl font-medium">
                {input.installed ? '已安装的企业内容' : '企业插件与技能'}
              </h1>
              <p className="mt-2 mb-6 text-sm text-muted-foreground">
                {input.installed
                  ? '查看本机副本和当前账号的使用权限。'
                  : '浏览管理员已发布且通过扫描的插件和独立技能。'}
              </p>
              <div className="mb-4 flex flex-wrap items-center gap-3">
                <Tabs
                  value={input.type}
                  onValueChange={(value) => {
                    setSearch('')
                    filter({ type: value as MarketKind, query: '', tag: '' })
                  }}
                >
                  <TabsList>
                    <TabsTrigger value="PLUGIN">插件</TabsTrigger>
                    <TabsTrigger value="SKILL">技能</TabsTrigger>
                  </TabsList>
                </Tabs>
                <label className="relative min-w-36 flex-1">
                  <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    type="search"
                    value={search}
                    className="pl-9"
                    maxLength={256}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder={'搜索企业' + kind}
                    aria-label={'搜索企业' + kind}
                  />
                </label>
                {!input.installed && (
                  <select
                    className="h-8 rounded-md border bg-background px-2 text-sm"
                    aria-label="排序"
                    value={input.sort}
                    onChange={(e) =>
                      filter({
                        sort: e.target.value as MarketListInput['sort'],
                        order: e.target.value === 'name' ? 'asc' : 'desc'
                      })
                    }
                  >
                    <option value="updated_at">最近更新</option>
                    <option value="download_count">下载最多</option>
                    <option value="name">名称</option>
                  </select>
                )}
              </div>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={!input.tag ? 'secondary' : 'ghost'}
                  onClick={() => filter({ tag: '' })}
                >
                  全部标签
                </Button>
                {[...new Set([input.tag, ...(result?.items.flatMap((i) => i.tags) ?? [])])]
                  .filter(Boolean)
                  .slice(0, 12)
                  .map((tag) => (
                    <Button
                      key={tag}
                      type="button"
                      size="sm"
                      variant={input.tag === tag ? 'secondary' : 'ghost'}
                      className="max-w-44 truncate"
                      onClick={() => filter({ tag: input.tag === tag ? '' : tag })}
                    >
                      {tag}
                    </Button>
                  ))}
                <form
                  className="relative w-36"
                  onSubmit={(e) => {
                    e.preventDefault()
                    const field = e.currentTarget.elements.namedItem('tag')
                    if (!(field instanceof HTMLInputElement)) return
                    filter({ tag: field.value.trim() })
                    field.value = ''
                  }}
                >
                  <Input
                    name="tag"
                    className="h-8 pr-8"
                    maxLength={MARKET_TAG_MAX_LENGTH}
                    aria-label="输入标签"
                    placeholder="输入其他标签"
                  />
                  <Button
                    type="submit"
                    variant="ghost"
                    size="icon-sm"
                    aria-label="按标签筛选"
                    className="absolute top-0 right-0"
                  >
                    <SearchIcon className="size-3.5" />
                  </Button>
                </form>
              </div>
            </>
          )}
          {notice && (
            <p
              role="alert"
              className="my-3 rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {notice}
            </p>
          )}
          {!data && (
            <div
              role="status"
              className="flex justify-center gap-2 py-12 text-sm text-muted-foreground"
            >
              <Loader2Icon className="size-4 animate-spin" />
              正在读取{kind}…
            </div>
          )}
          {data && !data.ok && (
            <div role="alert" className="space-y-4 py-12 text-center text-sm">
              <p>{data.message}</p>
              <Button type="button" variant="outline" size="sm" onClick={() => reload()}>
                重试
              </Button>
            </div>
          )}
          {!selection && result && (
            <>
              {!result.items.length && (
                <p className="py-14 text-center text-sm text-muted-foreground">
                  {input.query || input.tag
                    ? '没有匹配的' + kind
                    : input.installed
                      ? '尚未安装企业' + kind
                      : '暂无已上架的' + kind}
                </p>
              )}
              <div className="space-y-1">
                {result.items.map((item) => (
                  <PluginCard
                    key={item.itemId}
                    title={item.name}
                    description={item.description || '暂无说明'}
                    icon={
                      <PluginImage
                        icon={icon(item)}
                        title={item.name}
                        fallback={symbol(item.type)}
                        className="size-11 rounded-xl"
                      />
                    }
                    onClick={() => {
                      setNotice('')
                      select(target(item))
                    }}
                    ariaLabel={'查看 ' + item.name}
                    actions={
                      input.installed ? (
                        localActions(item)
                      ) : (
                        <ChevronRightIcon className="size-4 text-muted-foreground" />
                      )
                    }
                  >
                    <p className="mt-1 truncate text-xs text-muted-foreground">
                      {[
                        item.version,
                        item.category,
                        item.author,
                        ...item.tags.slice(0, 2),
                        item.download_count != null ? item.download_count + ' 次下载' : '',
                        status(item)
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </PluginCard>
                ))}
              </div>
              {(input.page > 1 || result.more) && (
                <div className="mt-5 flex items-center justify-between border-t pt-4 text-sm">
                  <span className="text-muted-foreground">共 {result.total} 项</span>
                  <div className="flex items-center gap-3">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="上一页"
                      disabled={input.page === 1}
                      onClick={() => filter({ page: input.page - 1 })}
                    >
                      <ChevronLeftIcon />
                    </Button>
                    {input.page}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label="下一页"
                      disabled={!result.more}
                      onClick={() => filter({ page: input.page + 1 })}
                    >
                      <ChevronRightIcon />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
          {selection && detail && (
            <MarketItem
              item={detail}
              pending={pending}
              localActions={localActions(detail)}
              install={() =>
                void act({
                  version: 1,
                  ...target(detail),
                  action: 'install',
                  releaseRef: detail.releaseRef
                })
              }
              onPrompt={(prompt) => void onPrompt(detail, prompt)}
              onExternal={onExternal}
            />
          )}
        </div>
      </ScrollArea>
    </main>
  )
}

function MarketItem({
  item,
  pending,
  install,
  localActions,
  onPrompt,
  onExternal
}: {
  item: MarketDetail
  pending: boolean
  install: () => void
  localActions: React.ReactNode
  onPrompt: (value: string) => void
  onExternal: (url: string) => void
}): React.JSX.Element {
  const { display, local } = item
  const title = display?.display_name || item.name
  const prompts = display?.default_prompts ?? []
  const rows = [
    ['名称', title !== item.name ? item.name : undefined],
    ['市场版本', item.version],
    [
      '包内版本',
      item.packageVersion && item.packageVersion !== item.version ? item.packageVersion : undefined
    ],
    ['本机版本', local?.version],
    ['开发者', display?.author ?? item.author],
    ['分类', display?.category ?? item.category],
    ['标签', item.tags.join('、')],
    ['下载量', item.download_count?.toLocaleString()],
    ['内含技能', item.skills?.join('、')],
    ['MCP 服务', display?.mcp_servers?.join('、')],
    ['Hook 事件', display?.hook_events?.join('、')]
  ]
  return (
    <article className="[--detail-page-inline-inset:0rem]">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <PluginImage
            icon={icon(item)}
            title={title}
            fallback={symbol(item.type)}
            className="size-14 shrink-0 rounded-xl"
          />
          <div className="min-w-0">
            <h1 className="truncate text-xl font-medium">{title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {display?.short_description || item.description}
            </p>
            {local && <p className="mt-1 text-sm">{status(item)}</p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {localActions}
          <Button
            type="button"
            disabled={pending || item.installationPaused}
            onClick={install}
            variant={
              !local || local.updateAvailable || local.state === 'revoked' ? 'default' : 'outline'
            }
          >
            {pending ? (
              <Loader2Icon className="size-4 animate-spin" />
            ) : (
              <DownloadIcon className="size-4" />
            )}
            {item.installationPaused
              ? '企业已暂停安装和更新'
              : !local
                ? '安装'
                : local.updateAvailable
                  ? '更新并启用'
                  : '重新安装'}
          </Button>
        </div>
      </div>
      {local?.state === 'revoked' && (
        <p className="mb-5 rounded-xl bg-muted p-3 text-sm">
          旧副本已由管理员停用。重新安装或更新后才能使用。
        </p>
      )}
      {prompts.length > 0 ? (
        <PluginPromptCards
          detail={{
            defaultPrompts: prompts,
            screenshots: item.screenshot ? [item.screenshot] : [],
            brandColor: display?.brand_color
          }}
          title={title}
          icon={icon(item)}
          pending={pending}
          disabled={local?.state !== 'enabled' || local.updateAvailable}
          onActivatePrompt={onPrompt}
        />
      ) : (
        item.screenshot && (
          <img
            src={item.screenshot}
            className="mb-6 w-full rounded-2xl object-contain"
            alt={title + ' 截图'}
            onError={(e) => {
              e.currentTarget.hidden = true
            }}
          />
        )
      )}
      {display?.long_description && (
        <p className="mb-8 text-sm leading-6 whitespace-pre-wrap">{display.long_description}</p>
      )}
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-medium">信息</h2>
        {prompts.length > 0 && item.screenshot && (
          <ScreenshotPreview key={item.screenshot} title={title} src={item.screenshot} />
        )}
      </div>
      <dl className="space-y-3 text-sm">
        {rows.map(([key, value]) =>
          value ? (
            <div key={key} className="grid grid-cols-[7rem_1fr] gap-3">
              <dt className="text-muted-foreground">{key}</dt>
              <dd className="break-words">{value}</dd>
            </div>
          ) : null
        )}
      </dl>
      <div className="mt-5 flex gap-3">
        {(
          [
            ['网站', display?.website_url],
            ['隐私政策', display?.privacy_policy_url],
            ['服务条款', display?.terms_of_service_url]
          ] as const
        ).map(([label, url]) =>
          url ? (
            <Button type="button" variant="link" key={label} onClick={() => onExternal(url)}>
              {label}
            </Button>
          ) : null
        )}
      </div>
    </article>
  )
}

function ScreenshotPreview({ title, src }: { title: string; src: string }): React.JSX.Element {
  const [failed, setFailed] = React.useState(false)
  return (
    <Dialog
      onOpenChange={(open) => {
        if (open) setFailed(false)
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="ghost" className="text-muted-foreground">
          <ImageIcon className="size-4" />
          查看截图
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="sm:max-w-[min(90vw,64rem)]">
        <DialogTitle className="truncate pr-8">{title} 截图</DialogTitle>
        {failed ? (
          <p role="status" className="text-sm text-muted-foreground">
            截图暂不可用，请刷新后重试。
          </p>
        ) : (
          <img
            src={src}
            alt={title + ' 截图'}
            draggable={false}
            className="mx-auto max-h-[75vh] max-w-full rounded-lg object-contain"
            onError={() => setFailed(true)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}
