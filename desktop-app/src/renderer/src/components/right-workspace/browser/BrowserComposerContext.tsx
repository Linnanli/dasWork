import { Globe2Icon, XIcon } from 'lucide-react'
import { useContext } from 'react'
import { Button } from '@/components/ui/button'
import { useOptionalWorkspaceContainer } from '../../workspace-container/WorkspaceContainerProvider'
import { tabPanelId } from '../../workspace-container/workspaceReducer'
import { BrowserReferenceContext } from './browserReferenceContext'

export function BrowserComposerContext(): React.JSX.Element {
  const attachment = useContext(BrowserReferenceContext)
  const selected = attachment?.selected
  return (
    <>
      <BrowserActivityStatus />
      {selected && (
        <div
          data-slot="browser-reference"
          className="flex max-w-full items-center gap-2 self-start rounded-lg bg-muted px-2 py-1 text-xs"
          title={selected.url}
        >
          <Globe2Icon className="size-3.5 shrink-0" />
          <span className="truncate">
            {'background' in selected
              ? '后台查询 · ' + new URL(selected.url).hostname
              : selected.annotation
                ? '网页批注 · ' +
                  (selected.annotation.others?.length
                    ? 1 + selected.annotation.others.length + ' 处 · '
                    : '') +
                  selected.annotation.comment
                : selected.title || new URL(selected.url).hostname}
          </span>
          <span className="shrink-0 text-muted-foreground">
            {'background' in selected ? '新建后台页' : '指定此页'}
          </span>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label="移除标签页引用"
            onClick={() => attachment.select()}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      )}
    </>
  )
}

function BrowserActivityStatus(): React.JSX.Element | null {
  const container = useOptionalWorkspaceContainer()
  const activity = container?.browserActivity
  if (!container || !activity) return null
  const { tabId, label, handoff } = activity
  const panelId = tabId && tabPanelId(container.state, tabId)
  const position = tabId && panelId && container.state.panels[panelId].tabIds.indexOf(tabId) + 1
  const showPage = `显示${panelId === 'right' ? '右侧' : '底部'}第 ${position} 个标签页 · ${label}`
  return (
    <div
      role="status"
      data-slot="browser-activity"
      className="flex min-w-0 items-center gap-1.5 px-2 text-xs text-muted-foreground"
    >
      <Globe2Icon className="size-3.5 shrink-0" />
      <span className="shrink-0">
        {handoff ? '等待你交还此页' : tabId ? 'AI 正在浏览' : 'AI 正在后台浏览'}
      </span>
      {tabId && panelId ? (
        <button
          type="button"
          title={showPage}
          aria-label={showPage}
          className="truncate text-foreground hover:underline"
          onClick={() => container.dispatch({ type: 'activate-tab', panelId, tabId })}
        >
          {label}
        </button>
      ) : (
        <span className="truncate">{label}</span>
      )}
    </div>
  )
}
