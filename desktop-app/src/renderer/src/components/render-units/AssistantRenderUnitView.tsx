import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  useEffectEvent,
  type ReactNode
} from 'react'
import type { ToolCallMessagePartStatus } from '@assistant-ui/react'
import { ChevronDownIcon } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { ToolFallback } from '@/components/assistant-ui/tool-fallback'
import {
  CollapsedActivityDetails,
  McpToolCallDetails,
  ReviewCommentsDetails,
  SpecialEntryRenderer,
  UnknownPartRenderer,
  WebSearchDetails
} from './renderUnitDetails'
import { ToolActivityGroupShell } from './toolActivityGroupShell'
import {
  MultiAgentToolItemDetails,
  SubagentActivityGroup,
  type OpenSubagentConversation
} from './subagentActivity'
import { ImageViewActivity } from './imageViewActivity'
import { renderUnitAttributes } from './renderUnitAttributes'
import { ConversationPresentationProvider } from './ConversationPresentationProvider'
import { useConversationReadOnly } from './conversationPresentationContext'
import { blockedAssistantMessageText } from '@/lib/assistantMessages'
import { type AssistantRenderUnit, type ToolItem } from '@/lib/assistantRenderUnits'
import {
  buildToolActivityDisplayModel,
  buildToolItemDisplay,
  type ToolItemDisplay
} from '@/lib/toolActivityDisplay'
import { cn } from '@/lib/utils'

type RenderText = (text: string, unit?: AssistantRenderUnit) => ReactNode
const RenderTextContext = createContext<RenderText | null>(null)

/** Shared native message presentation. Host actions must be explicitly disabled for business-only views. */
export function AssistantRenderUnitView(
  props: Parameters<typeof RenderUnit>[0] & {
    renderText: RenderText
    readOnly?: boolean
  }
): React.JSX.Element {
  return (
    <ConversationPresentationProvider readOnly={props.readOnly ?? false}>
      <RenderTextContext.Provider value={props.renderText}>
        <RenderUnit {...props} />
      </RenderTextContext.Provider>
    </ConversationPresentationProvider>
  )
}

function RenderUnit({
  unit,
  pendingStatusText,
  onOpenConversation,
  workspaceCwd,
  canOpenLocalPaths
}: {
  unit: AssistantRenderUnit
  pendingStatusText: string
  onOpenConversation?: OpenSubagentConversation
  workspaceCwd?: string
  canOpenLocalPaths: boolean
}): React.JSX.Element | null {
  const renderText = useContext(RenderTextContext)!
  switch (unit.type) {
    case 'message-thinking':
      return (
        <span
          data-slot="message-thinking-unit"
          className="inline-flex max-w-full min-w-0 items-center overflow-hidden text-sm text-muted-foreground"
          {...renderUnitAttributes(unit)}
        >
          <span aria-hidden className="h-4 w-0 shrink-0" />
          <span className="shimmer min-w-0 flex-1 truncate select-none leading-none motion-reduce:animate-none">
            {pendingStatusText}
          </span>
        </span>
      )
    case 'text':
      return <>{renderText(unit.text, unit)}</>
    case 'review-comments':
      return <ReviewCommentsDetails unit={unit} />
    case 'reasoning-group':
      return (
        <ReasoningGroupUnit
          unit={unit}
          pendingStatusText={pendingStatusText}
          onOpenConversation={onOpenConversation}
          workspaceCwd={workspaceCwd}
          canOpenLocalPaths={canOpenLocalPaths}
        />
      )
    case 'subagent-activity-group':
      return <SubagentActivityGroup unit={unit} onOpenConversation={onOpenConversation} />
    case 'entry':
      return (
        <EntryUnit
          unit={unit}
          workspaceCwd={workspaceCwd}
          canOpenLocalPaths={canOpenLocalPaths}
          onOpenConversation={onOpenConversation}
        />
      )
    case 'tool-group':
      return (
        <ToolGroupUnit
          unit={unit}
          pendingStatusText={pendingStatusText}
          onOpenConversation={onOpenConversation}
        />
      )
    case 'unknown':
      return <UnknownUnit unit={unit} />
  }
}

function ReasoningGroupUnit({
  unit,
  pendingStatusText,
  onOpenConversation,
  workspaceCwd,
  canOpenLocalPaths
}: {
  unit: Extract<AssistantRenderUnit, { type: 'reasoning-group' }>
  pendingStatusText: string
  onOpenConversation?: OpenSubagentConversation
  workspaceCwd?: string
  canOpenLocalPaths: boolean
}): React.JSX.Element {
  const isActive = unit.active === true
  const [userExpanded, setUserExpanded] = useState<boolean | undefined>(undefined)
  const expanded = unit.canCollapse ? (userExpanded ?? unit.defaultExpanded) : true
  const measuredDurationMs = useReasoningElapsedDuration(isActive)
  let label = isActive
    ? `已处理 · 耗时 ${formatProcessedDuration(measuredDurationMs ?? 0)}`
    : processedDurationLabel(unit.durationMs ?? measuredDurationMs)
  if (unit.state === 'blocked') label = blockedAssistantMessageText

  return (
    <Collapsible
      data-slot="reasoning-group"
      open={expanded}
      onOpenChange={unit.canCollapse ? setUserExpanded : undefined}
      disabled={!unit.canCollapse}
      className="group/reasoning my-2 w-full"
      {...renderUnitAttributes(unit)}
    >
      <div data-slot="reasoning-group-header">
        <CollapsibleTrigger
          data-slot="reasoning-group-trigger"
          disabled={!unit.canCollapse}
          className={cn(
            'group/trigger flex w-fit items-center gap-2 py-1.5 text-muted-foreground transition-colors hover:text-foreground',
            !unit.canCollapse && 'cursor-default hover:text-muted-foreground'
          )}
        >
          <span data-slot="reasoning-group-label" className="relative inline-block">
            {label}
          </span>
          <ChevronDownIcon
            aria-hidden
            className="size-3.5 transition-transform duration-200 group-data-[state=closed]/trigger:-rotate-90"
          />
        </CollapsibleTrigger>
      </div>
      <hr data-slot="reasoning-group-divider" className="mb-4 border-border" />
      <CollapsibleContent
        data-slot="reasoning-group-content"
        className="overflow-hidden outline-none data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down"
      >
        <div className="min-w-0 space-y-4">
          {unit.children.map((child) => (
            <div key={child.key} data-slot="reasoning-process-item" className="min-w-0">
              <RenderUnit
                unit={child}
                pendingStatusText={pendingStatusText}
                onOpenConversation={onOpenConversation}
                workspaceCwd={workspaceCwd}
                canOpenLocalPaths={canOpenLocalPaths}
              />
            </div>
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

type ReasoningTimerState = {
  active: boolean
  startedAt?: number
  updatedAt: number
  completedDurationMs?: number
}

function useReasoningElapsedDuration(isActive: boolean): number | undefined {
  const [timer, setTimer] = useState<ReasoningTimerState>(() => {
    const now = Date.now()
    return {
      active: isActive,
      startedAt: isActive ? now : undefined,
      updatedAt: now
    }
  })
  const wasActive = useRef(isActive)
  const startTimer = useEffectEvent(() => {
    const startedAt = Date.now()
    setTimer({ active: true, startedAt, updatedAt: startedAt })
  })
  const stopTimer = useEffectEvent(() => {
    setTimer((current) => {
      if (!current.active || current.startedAt === undefined) return current
      const completedAt = Date.now()
      return {
        active: false,
        updatedAt: completedAt,
        completedDurationMs: Math.max(0, completedAt - current.startedAt)
      }
    })
  })

  useEffect(() => {
    if (!wasActive.current && isActive) startTimer()
    if (wasActive.current && !isActive) stopTimer()
    wasActive.current = isActive
  }, [isActive])

  useEffect(() => {
    if (!isActive) return

    const intervalId = window.setInterval(() => {
      setTimer((current) => (current.active ? { ...current, updatedAt: Date.now() } : current))
    }, 1_000)

    return () => window.clearInterval(intervalId)
  }, [isActive])

  if (isActive) {
    if (!timer.active || timer.startedAt === undefined) return 0
    return Math.max(0, timer.updatedAt - timer.startedAt)
  }

  return timer.completedDurationMs
}

function processedDurationLabel(durationMs: number | undefined): string {
  if (durationMs === undefined || !Number.isFinite(durationMs)) return '已处理'
  return `已处理 · 耗时 ${formatProcessedDuration(durationMs)}`
}

function formatProcessedDuration(durationMs: number): string {
  const roundedSeconds = Math.max(0, Math.round(durationMs / 1000))
  const totalSeconds = durationMs > 0 ? Math.max(1, roundedSeconds) : 0

  if (durationMs < 60_000) return `${totalSeconds} 秒`

  const seconds = totalSeconds % 60
  const totalMinutes = Math.floor(totalSeconds / 60)

  if (durationMs < 3_600_000) return `${totalMinutes} 分 ${seconds} 秒`

  const minutes = totalMinutes % 60
  const hours = Math.floor(totalMinutes / 60)
  return `${hours} 小时 ${minutes} 分 ${seconds} 秒`
}

function ToolGroupUnit({
  unit,
  pendingStatusText,
  onOpenConversation
}: {
  unit: Extract<AssistantRenderUnit, { type: 'tool-group' }>
  pendingStatusText: string
  onOpenConversation?: OpenSubagentConversation
}): React.JSX.Element {
  const readOnly = useConversationReadOnly()
  if (!readOnly && unit.kind === 'image-view') return <ImageViewActivity unit={unit} />
  const displayModel = buildToolActivityDisplayModel(unit, { pendingLabel: pendingStatusText })

  return (
    <ToolActivityGroupShell
      unit={unit}
      slot="tool-group-unit"
      display={displayModel.group}
      defaultOpen={false}
    >
      <CollapsedActivityDetails detailRows={displayModel.group.detailRows} />
      {unit.dynamicMetadata?.hasRegistryMetadata === false ? (
        <p className="text-xs text-muted-foreground">动态工具缺少完整显示元数据</p>
      ) : null}
      {unit.children.map((item, index) => (
        <ToolItemRenderer
          key={`${item.id}:${index}`}
          item={item}
          display={displayModel.items[index] ?? buildToolItemDisplay(item, unit)}
          index={index}
          group={unit}
          onOpenConversation={onOpenConversation}
        />
      ))}
    </ToolActivityGroupShell>
  )
}

function ToolItemRenderer({
  item,
  display,
  index,
  group,
  onOpenConversation
}: {
  item: ToolItem
  display: ToolItemDisplay
  index: number
  group: Extract<AssistantRenderUnit, { type: 'tool-group' }>
  onOpenConversation?: OpenSubagentConversation
}): React.JSX.Element {
  if (item.kind === 'mcpToolCall') {
    return <McpToolCallDetails parts={[item.rawPart]} mcpSource={item.source ?? group.mcpSource} />
  }

  if (item.kind === 'webSearch') {
    return <WebSearchDetails parts={[item.rawPart]} />
  }

  if (item.kind === 'collabAgentToolCall' || item.kind === 'collabToolCall') {
    return <MultiAgentToolItemDetails item={item} onOpenConversation={onOpenConversation} />
  }

  return (
    <>
      {renderToolPart(
        item.rawPart,
        index,
        undefined,
        item.dynamicMetadata ?? group.dynamicMetadata,
        item,
        display
      )}
    </>
  )
}

function EntryUnit({
  unit,
  workspaceCwd,
  canOpenLocalPaths
}: {
  unit: Extract<AssistantRenderUnit, { type: 'entry' }>
  workspaceCwd?: string
  canOpenLocalPaths: boolean
  onOpenConversation?: OpenSubagentConversation
}): React.JSX.Element | null {
  const renderText = useContext(RenderTextContext)!
  if (unit.renderMode === 'known-null') return null

  if (unit.renderMode === 'text') {
    const text = entryText(unit)
    return text ? <>{renderText(text, unit)}</> : null
  }

  if (unit.renderMode === 'custom') {
    return (
      <SpecialEntryRenderer
        unit={unit}
        workspaceCwd={workspaceCwd}
        canOpenLocalPaths={canOpenLocalPaths}
      />
    )
  }

  return (
    <div data-slot="entry-unit" {...renderUnitAttributes(unit)}>
      <AssistantToolPart part={unit.part} unit={unit} />
    </div>
  )
}

function UnknownUnit({
  unit
}: {
  unit: Extract<AssistantRenderUnit, { type: 'unknown' }>
}): React.JSX.Element {
  if (isRenderableUnknownPart(unit.part)) {
    return <UnknownPartRenderer part={unit.part} unit={unit} />
  }

  return (
    <div
      aria-hidden="true"
      className="hidden"
      data-slot="unknown-render-unit"
      {...renderUnitAttributes(unit)}
    />
  )
}

function isRenderableUnknownPart(part: Record<string, unknown>): boolean {
  return part.type === 'file' && stringRecordValue(part, 'mediaType')?.startsWith('image/') === true
}

function entryText(unit: Extract<AssistantRenderUnit, { type: 'entry' }>): string | undefined {
  const item = unit.item
  return (
    stringRecordValue(item, 'message') ??
    stringRecordValue(item, 'text') ??
    stringRecordValue(item, 'content') ??
    stringRecordValue(unit.part, 'text')
  )
}

function AssistantToolPart({
  part,
  unit
}: {
  part: Record<string, unknown>
  unit: Extract<AssistantRenderUnit, { type: 'entry' }>
}): ReactNode {
  return renderToolPart(part, unit.partIndex, unit)
}

function renderToolPart(
  part: Record<string, unknown>,
  index: number,
  unit?: Extract<AssistantRenderUnit, { type: 'entry' }>,
  _dynamicMetadata?: unknown,
  item?: ToolItem,
  display?: ToolItemDisplay
): ReactNode {
  const toolUI = part.toolUI as ReactNode | undefined

  const activeStatus = toolStatusForPart(part)
  const itemDisplay = display ?? (item ? buildToolItemDisplay(item) : undefined)

  return (
    <ToolPresentation toolUI={toolUI}>
      <ToolFallback
        {...(part as React.ComponentProps<typeof ToolFallback>)}
        key={String(part.toolCallId ?? index)}
        toolName={stringRecordValue(part, 'toolName') ?? unit?.itemType ?? 'unknown_tool'}
        status={activeStatus ?? { type: 'complete' }}
        display={itemDisplay}
        summaryLabel={itemDisplay?.label ?? item?.label ?? unit?.summary?.label}
        summaryIcon={itemDisplay?.icon ?? unit?.summary?.icon}
      />
    </ToolPresentation>
  )
}

function toolStatusForPart(part: Record<string, unknown>): ToolCallMessagePartStatus | undefined {
  if (isToolCallStatus(part.status)) return part.status
  if (part.preliminary === true) return { type: 'running' }

  return toolStatusForAiSdkState(part.state)
}

function toolStatusForAiSdkState(state: unknown): ToolCallMessagePartStatus | undefined {
  if (state === 'approval-requested') return { type: 'requires-action', reason: 'interrupt' }
  if (
    state === 'input-streaming' ||
    state === 'input-available' ||
    state === 'approval-responded'
  ) {
    return { type: 'running' }
  }
  if (state === 'output-error') return { type: 'incomplete', reason: 'error' }
  if (state === 'output-available' || state === 'output-denied') return { type: 'complete' }
  return undefined
}

function stringRecordValue(
  value: Record<string, unknown> | undefined,
  key: string
): string | undefined {
  const result = value?.[key]
  return typeof result === 'string' ? result : undefined
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isToolCallStatus(value: unknown): value is ToolCallMessagePartStatus {
  if (!isRecord(value)) return false
  return (
    value.type === 'running' ||
    value.type === 'complete' ||
    value.type === 'requires-action' ||
    value.type === 'incomplete'
  )
}

function ToolPresentation({
  toolUI,
  children
}: {
  toolUI?: ReactNode
  children: ReactNode
}): React.JSX.Element {
  const readOnly = useConversationReadOnly()
  return <>{!readOnly && toolUI ? toolUI : children}</>
}
