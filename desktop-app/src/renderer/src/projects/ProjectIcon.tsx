import { useEffect, useState } from 'react'
import type { ProjectEmoji } from './projectEmojiCatalog'
import {
  Clock3,
  Smile,
  Hand,
  Utensils,
  Car,
  Volleyball,
  Flag,
  BookOpen,
  CircleDollarSign,
  GraduationCap,
  Pencil,
  PenTool,
  SquareTerminal,
  Popcorn,
  PencilRuler,
  Stethoscope,
  Asterisk,
  Flower2,
  Weight,
  Dumbbell,
  NotebookText,
  Scale,
  Globe2,
  Plane,
  Wrench,
  PawPrint,
  Brain,
  Sprout,
  Briefcase,
  ChartNoAxesCombined,
  Check,
  CodeXml,
  Database,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  Globe,
  Heart,
  Image,
  Laptop,
  Layers,
  Lightbulb,
  Music,
  Palette,
  Rocket,
  Star,
  Zap
} from 'lucide-react'

import { Input } from '@/components/ui/input'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { isSingleProjectEmoji } from '../../../shared/projects/projectDetails'
import {
  projectIconColors,
  projectIconNames,
  type ProjectIconStyle,
  type ProjectSelection,
  type ProjectState
} from '../../../shared/projects/projectTypes'

const symbols = {
  finance: [CircleDollarSign, '财务'],
  education: [GraduationCap, '教育'],
  pencil: [Pencil, '写作'],
  pen: [PenTool, '钢笔'],
  terminal: [SquareTerminal, '终端'],
  movie: [Popcorn, '电影'],
  ruler: [PencilRuler, '绘图'],
  health: [Stethoscope, '健康'],
  medicine: [Asterisk, '医疗'],
  lotus: [Flower2, '莲花'],
  weight: [Weight, '重量'],
  gym: [Dumbbell, '健身'],
  notes: [NotebookText, '笔记'],
  law: [Scale, '法律'],
  earth: [Globe2, '地球'],
  plane: [Plane, '旅行'],
  wrench: [Wrench, '工具'],
  pet: [PawPrint, '宠物'],
  brain: [Brain, '大脑'],
  plant: [Sprout, '植物'],
  folder: [Folder, '文件夹'],
  code: [CodeXml, '代码'],
  book: [BookOpen, '书籍'],
  briefcase: [Briefcase, '工作'],
  chart: [ChartNoAxesCombined, '图表'],
  database: [Database, '数据库'],
  file: [FileText, '文档'],
  flask: [FlaskConical, '实验'],
  globe: [Globe, '网站'],
  heart: [Heart, '爱心'],
  image: [Image, '图片'],
  layers: [Layers, '图层'],
  lightbulb: [Lightbulb, '灵感'],
  music: [Music, '音乐'],
  palette: [Palette, '设计'],
  rocket: [Rocket, '火箭'],
  star: [Star, '星星'],
  zap: [Zap, '闪电']
} as const
const colors = {
  default: ['text-muted-foreground', '默认'],
  red: ['text-red-500', '红色'],
  orange: ['text-orange-500', '橙色'],
  yellow: ['text-yellow-600 dark:text-yellow-400', '黄色'],
  green: ['text-green-600 dark:text-green-400', '绿色'],
  blue: ['text-blue-500', '蓝色'],
  purple: ['text-violet-500', '紫色'],
  pink: ['text-pink-500', '粉色']
} as const
const suggestions = ['😁', '👍', '❤️', '🎉', '🚀', '👀', '🙏', '🔥']
const categories = [
  [-1, '建议', Clock3],
  [0, '表情与情感', Smile],
  [1, '人物与身体', Hand],
  [3, '动物与自然', PawPrint],
  [4, '食物与饮品', Utensils],
  [5, '旅行与地点', Car],
  [6, '活动', Volleyball],
  [7, '物品', Lightbulb],
  [8, '符号', Heart],
  [9, '旗帜', Flag]
] as const

const initialIcon = { name: 'folder', color: 'default' } as const

export function ProjectIcon({
  selection,
  state,
  expanded,
  className = 'size-4'
}: {
  state: ProjectState | null
  selection?: ProjectSelection
  expanded?: boolean
  className?: string
}): React.JSX.Element {
  if (selection?.projectKind === 'remote') return <Laptop className={className} />
  const icon =
    selection?.projectKind === 'local'
      ? state?.localProjects[selection.projectId]?.icon
      : selection?.projectKind === 'path'
        ? state?.workspaceRootOptions.find((o) => o.hostId === 'local' && o.root === selection.path)
            ?.icon
        : undefined
  return <Mark icon={icon} className={className} expanded={expanded} />
}

function Mark({
  icon = initialIcon,
  expanded,
  className
}: {
  icon?: ProjectIconStyle
  expanded?: boolean
  className: string
}): React.JSX.Element {
  if ('emoji' in icon)
    return (
      <span aria-hidden className={cn('inline-grid place-items-center leading-none', className)}>
        {icon.emoji}
      </span>
    )
  const Glyph =
    expanded && icon.name === 'folder' ? FolderOpen : (symbols[icon.name] ?? symbols.folder)[0]
  return <Glyph aria-hidden className={cn(className, (colors[icon.color] ?? colors.default)[0])} />
}

export function ProjectIconPicker({
  value = initialIcon,
  onChange
}: {
  value?: ProjectIconStyle
  onChange: (style: ProjectIconStyle) => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const [mode, setMode] = useState('name' in value ? 'icons' : 'emoji')
  const showIcons = mode === 'icons'
  const query = search.trim().toLowerCase()
  const icons = projectIconNames.filter((name) => (name + ' ' + symbols[name][1]).includes(query))
  const [catalog, setCatalog] = useState<ProjectEmoji[]>()
  const [category, setCategory] = useState(-1)
  useEffect(() => {
    if (open && !showIcons && !catalog)
      void import('./projectEmojiCatalog')
        .then(({ projectEmoji }) => setCatalog(projectEmoji))
        .catch(() => setCatalog([]))
  }, [open, showIcons, catalog])
  const pasted = query && isSingleProjectEmoji(query)
  const matches = pasted
    ? [{ glyph: query, label: query }]
    : (catalog ?? []).filter((item) =>
        query ? item.keywords.includes(query) : item.group === Math.max(0, category)
      )
  const style = 'name' in value ? value : initialIcon
  const select = (icon: ProjectIconStyle): void => {
    onChange(icon)
    setOpen(false)
  }
  function emojiGrid(items: Pick<ProjectEmoji, 'glyph' | 'label'>[]): React.JSX.Element {
    return (
      <div className="grid grid-cols-8 justify-items-center">
        {items.map(({ glyph, label }) => (
          <button
            type="button"
            key={glyph}
            title={label}
            aria-label={label}
            aria-pressed={'emoji' in value && value.emoji === glyph}
            className="grid size-9 place-items-center rounded-lg text-[21px] leading-none outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring aria-pressed:bg-muted"
            onClick={() => select({ emoji: glyph })}
          >
            {glyph}
          </button>
        ))}
      </div>
    )
  }
  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next)
        setCategory(-1)
        if (next) setMode('name' in value ? 'icons' : 'emoji')
        setSearch('')
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-lg"
          className="h-full w-10 rounded-l-xl rounded-r-none border-r"
          aria-label="选择项目图标"
        >
          <Mark icon={value} className="size-5" />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="center"
        className="max-h-[var(--radix-popover-content-available-height)] w-[min(360px,90vw)] space-y-2 overflow-y-auto rounded-xl bg-sidebar-popover p-2.5"
        aria-label="项目图标"
      >
        <Tabs
          value={mode}
          onValueChange={(next) => {
            setMode(next)
            setSearch('')
          }}
        >
          <TabsList className="h-auto justify-start gap-1 bg-transparent p-0" aria-label="标记类型">
            <TabsTrigger
              className="h-6 rounded-full px-2 text-xs data-[state=active]:bg-muted"
              value="emoji"
            >
              Emoji
            </TabsTrigger>
            <TabsTrigger
              className="h-6 rounded-full px-2 text-xs data-[state=active]:bg-muted"
              value="icons"
            >
              图标
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <Input
          type="search"
          value={search}
          placeholder={showIcons ? '搜索图标' : '搜索或粘贴 Emoji'}
          aria-label="搜索图标或 Emoji"
          className="h-8 w-full rounded-lg bg-muted px-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
          onChange={(event) => {
            setSearch(event.target.value)
            if (isSingleProjectEmoji(event.target.value.trim())) setMode('emoji')
          }}
          maxLength={48}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            if (event.nativeEvent.isComposing) return
            if (showIcons && icons.length) select({ ...style, name: icons[0] })
            else if (!showIcons && matches.length) select({ emoji: matches[0].glyph })
          }}
        />
        {showIcons && (
          <div className="grid grid-cols-8 justify-items-center" role="group" aria-label="图标颜色">
            {projectIconColors.map((color) => (
              <Button
                key={color}
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-pressed={'color' in value && style.color === color}
                aria-label={colors[color][1]}
                title={colors[color][1]}
                onClick={() => onChange({ ...style, color })}
              >
                <span
                  className={cn(
                    'grid size-5 place-items-center rounded-full bg-current',
                    colors[color][0]
                  )}
                >
                  {'color' in value && style.color === color && (
                    <Check className="size-3 text-white" />
                  )}
                </span>
              </Button>
            ))}
          </div>
        )}
        {showIcons && icons.length > 0 && (
          <div
            className="grid grid-cols-8 justify-items-center gap-1"
            role="group"
            aria-label="图标"
          >
            {icons.map((name) => (
              <Button
                type="button"
                size="icon-sm"
                key={name}
                variant="ghost"
                title={symbols[name][1]}
                aria-label={symbols[name][1]}
                aria-pressed={'name' in value && value.name === name}
                className="aria-pressed:bg-muted"
                onClick={() => select({ ...style, name })}
              >
                <Mark icon={{ ...style, name }} className="size-4" />
              </Button>
            ))}
          </div>
        )}
        {!showIcons && (
          <>
            <div className="flex items-center justify-between" aria-label="Emoji 分类" role="group">
              {categories.map(([id, label, Icon]) => (
                <Button
                  key={id}
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  className="rounded-full text-muted-foreground aria-pressed:bg-muted aria-pressed:text-foreground"
                  title={label}
                  aria-label={label}
                  aria-pressed={!query && id === category}
                  onClick={() => {
                    setCategory(id)
                    setSearch('')
                  }}
                >
                  <Icon className="size-4" />
                </Button>
              ))}
            </div>
            <div
              key={category + ':' + query}
              className="h-[238px] overflow-y-auto pr-0.5"
              role="group"
              aria-label="Emoji"
            >
              {!query && category === -1 && (
                <>
                  <p className="px-1 text-xs text-muted-foreground">建议</p>
                  {emojiGrid(
                    suggestions.map((glyph) => ({
                      glyph,
                      label: catalog?.find((item) => item.glyph === glyph)?.label ?? glyph
                    }))
                  )}
                </>
              )}
              {!!matches.length && (
                <>
                  <p className="px-1 pt-1.5 text-xs text-muted-foreground">
                    {query
                      ? '搜索结果'
                      : categories.find(([id]) => id === Math.max(category, 0))?.[1]}
                  </p>
                  {emojiGrid(matches)}
                </>
              )}
              {!matches.length && (
                <p role="status" className="py-3 text-center text-sm text-muted-foreground">
                  {!catalog
                    ? '正在载入…'
                    : catalog.length
                      ? '没有匹配的 Emoji'
                      : '表情列表未能载入，请直接粘贴 Emoji'}
                </p>
              )}
            </div>
          </>
        )}
        {showIcons && !icons.length && (
          <p className="py-3 text-center text-sm text-muted-foreground">没有匹配的图标</p>
        )}
      </PopoverContent>
    </Popover>
  )
}
