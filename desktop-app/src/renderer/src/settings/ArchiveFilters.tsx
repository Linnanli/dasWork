import { Check, ChevronDown, FolderClosed, ListFilter, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import type { ArchiveKind, ArchiveSort } from './archiveModel'

const kinds = { all: '全部聊天', local: '本地', cloud: '云端' } as const
const sorts = { updated: '更新时间', created: '创建时间', alphabetical: '按字母顺序' } as const
const trigger =
  'h-7 rounded-[10px] border border-border bg-foreground/[0.035] px-3 text-sm shadow-none hover:bg-foreground/[0.07]'

type Props = {
  query: string
  onQuery(value: string): void
  kind: ArchiveKind
  onKind(value: ArchiveKind): void
  sort: ArchiveSort
  onSort(value: ArchiveSort): void
  project: string
  projects: Map<string, string>
  onProject(value: string): void
}

export function ArchiveFilters({
  query,
  onQuery,
  kind,
  onKind,
  sort,
  onSort,
  project,
  projects,
  onProject
}: Props): React.JSX.Element {
  return (
    <div className="sticky top-0 z-10 mt-9 flex flex-wrap items-center gap-2 bg-background pt-4 pb-5 dark:bg-[#191919]">
      <div className="relative min-w-0 basis-full min-[840px]:min-w-40 min-[840px]:flex-1">
        <Search
          className="pointer-events-none absolute top-2 left-3 size-4 text-muted-foreground"
          strokeWidth={1.6}
        />
        <Input
          aria-label="搜索已归档的聊天"
          placeholder="搜索已归档的聊天"
          className="h-8 rounded-full bg-foreground/[0.04] pl-9 text-base dark:border-white/15 dark:bg-white/[0.085]"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            aria-label="筛选已归档聊天"
            variant="ghost"
            className={trigger + ' w-36 max-w-[45%] justify-start'}
          >
            <ListFilter strokeWidth={1.6} />
            <span className="truncate">{kinds[kind]}</span>
            <ChevronDown className="ml-auto opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44">
          <DropdownMenuLabel>类型</DropdownMenuLabel>
          {(Object.keys(kinds) as ArchiveKind[]).map((key) => (
            <DropdownMenuItem key={key} onSelect={() => onKind(key)}>
              {kinds[key]}
              {kind === key && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>排序方式</DropdownMenuLabel>
          {(Object.keys(sorts) as ArchiveSort[]).map((key) => (
            <DropdownMenuItem key={key} onSelect={() => onSort(key)}>
              {sorts[key]}
              {sort === key && <Check className="ml-auto" />}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Select value={project} onValueChange={onProject}>
        <SelectTrigger
          aria-label="按项目筛选已归档的聊天"
          className={
            trigger + ' w-44 max-w-[52%] [&>span]:flex-1 [&>span]:truncate [&>span]:text-left'
          }
        >
          <FolderClosed className="size-4 shrink-0" strokeWidth={1.6} />
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start" className="max-w-xs">
          <SelectItem value="all">所有项目</SelectItem>
          {[...projects].map(([key, label]) => (
            <SelectItem key={key} value={key}>
              <span className="block truncate">{label}</span>
            </SelectItem>
          ))}
          <SelectItem value="projectless">聊天</SelectItem>
          <SelectItem value="automations">定时任务</SelectItem>
        </SelectContent>
      </Select>
    </div>
  )
}
