import { useState } from 'react'
import { AppWindow, Archive, ArrowLeft, Search } from 'lucide-react'
import { BrowserSettingsPage } from '@/components/right-workspace/browser/BrowserSettingsPage'
import type { useBrowserSettings } from '@/components/right-workspace/browser/useBrowserSettings'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { ArchivedChatsPage, type ArchivedChatsProps } from './ArchivedChatsPage'

const sections = [
  {
    id: 'archive',
    group: '数据与隐私',
    title: '已归档的聊天',
    keywords: '已归档的会话 取消归档 恢复 删除 archived chats',
    icon: Archive
  },
  {
    id: 'browser',
    group: '集成',
    title: '浏览器',
    keywords:
      'browser 常规 网站权限 地址 url 网页 链接 浏览数据 历史 下载 批注 截图 通知 位置 ai 受限站点 上传',
    icon: AppWindow
  }
] as const

export type SettingsSection = (typeof sections)[number]['id']

type Props = ArchivedChatsProps & {
  section: SettingsSection
  onSelect(section: SettingsSection): void
  browser: ReturnType<typeof useBrowserSettings>
  onReturn(): void
  onNavigate(url: string): void
}

export function SettingsPage({
  section,
  onSelect,
  browser,
  onReturn,
  onNavigate,
  ...archive
}: Props): React.JSX.Element {
  const [query, setQuery] = useState('')
  const [records, setRecords] = useState<'历史' | '下载'>()
  const matches = sections.filter(({ group, title, keywords }) =>
    [group, title, keywords].join(' ').includes(query.trim().toLocaleLowerCase())
  )
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          if (records) setRecords(undefined)
          else onReturn()
        }
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh w-screen max-w-none flex-col gap-0 overflow-hidden rounded-none border-none p-0 dark:bg-[#191919] sm:max-w-none sm:flex-row"
      >
        <div className="absolute inset-x-0 top-0 z-10 h-10 [-webkit-app-region:drag]" />
        <aside className="flex shrink-0 flex-col border-b bg-sidebar px-2 pt-10 pb-2 sm:w-[clamp(13rem,22vw,18.5625rem)] sm:border-r sm:border-b-0 dark:bg-[#202020]">
          <Button
            variant="ghost"
            className="h-8 self-start text-base has-[>svg]:px-2"
            onClick={onReturn}
          >
            <ArrowLeft strokeWidth={1.6} />
            返回应用
          </Button>
          <div className="relative mt-3.5">
            <Search
              strokeWidth={1.6}
              className="pointer-events-none absolute top-2 left-3 size-4 text-muted-foreground"
            />
            <Input
              aria-label="搜索设置"
              placeholder="搜索"
              className="h-8 rounded-full bg-transparent pl-9 text-base"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </div>
          <nav className="flex flex-wrap gap-x-2 overflow-y-auto sm:block" aria-label="设置导航">
            {matches.map(({ id, title, group, icon: Icon }) => (
              <div key={id} className="mt-1 sm:not-first:mt-6">
                <h2 className="hidden px-2 py-2 text-base font-medium text-muted-foreground sm:block">
                  {group}
                </h2>
                <Button
                  variant="ghost"
                  className="h-[30px] w-full justify-start rounded-lg text-base aria-[current=page]:bg-foreground/[0.08] has-[>svg]:px-2 dark:aria-[current=page]:bg-[#323232]"
                  aria-current={section === id ? 'page' : undefined}
                  onClick={() => {
                    setRecords(undefined)
                    onSelect(id)
                  }}
                >
                  <Icon strokeWidth={1.6} />
                  {title}
                </Button>
              </div>
            ))}
            {!matches.length && <p className="p-2 text-sm text-muted-foreground">没有匹配的设置</p>}
          </nav>
        </aside>
        <ScrollArea key={records ?? section} className="min-h-0 min-w-0 flex-1 sm:mt-10">
          <div className="mx-auto max-w-[52rem] px-5 pt-6 pb-16 sm:px-8 sm:pt-12 lg:pt-16">
            {section === 'archive' ? (
              <ArchivedChatsPage {...archive} />
            ) : (
              <BrowserSettingsPage
                {...browser}
                records={records}
                setRecords={setRecords}
                onNavigate={onNavigate}
              />
            )}
          </div>
        </ScrollArea>
      </DialogContent>
    </Dialog>
  )
}
