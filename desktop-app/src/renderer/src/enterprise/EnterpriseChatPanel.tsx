import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore
} from 'react'
import {
  enterpriseWorkspaceSelectResultSchema,
  type EnterpriseWorkspaceSelection,
  enterpriseChatListResultSchema,
  enterpriseChatHistoryResultSchema,
  type DesktopEnterpriseChatApi,
  type EnterpriseChatError,
  type EnterpriseChatSnapshot
} from '../../../shared/enterpriseChatApi'
import { readCodexMessageMetadata } from '../../../shared/codexMessageMetadata'
import { EnterpriseComposerInput } from './EnterpriseComposerInput'
import {
  EnterpriseChatConversation,
  type EnterpriseConversationSnapshot
} from './EnterpriseChatConversation'
import {
  enterpriseChatAuthFailed,
  enterpriseChatErrorText,
  enterpriseChatPhaseText,
  enterpriseChatRejectionText
} from './enterpriseChatPresentation'
import { AssistantRenderUnitView } from '@/components/render-units/AssistantRenderUnitView'
import { AssistantMarkdown } from '@/components/render-units/AssistantMarkdown'
import {
  InlineReferenceAnchor,
  InlineReferenceCodeToken,
  InlineReferenceProvider
} from '@/components/render-units/inlineReference'
import { inlineReferenceCodeTagName } from '@/lib/referenceInlineMarkdown'
import { buildAssistantRenderUnits, type AssistantRenderUnit } from '@/lib/assistantRenderUnits'
import { ConversationTurnErrorBoundary } from '@/components/conversation/ConversationTurnErrorBoundary'
import type { ConversationTranscriptMessage } from '@/runtime/ConversationTranscriptController'

const button = 'rounded-md border px-3 py-2 text-sm disabled:opacity-50'
const noSubscribe = (): (() => void) => () => undefined
const noConversation = (): null => null
const markdownComponents = {
  a: InlineReferenceAnchor,
  [inlineReferenceCodeTagName]: InlineReferenceCodeToken,
  img: ({ alt }: { alt?: string }) => (
    <span className="text-sm text-muted-foreground">图片：{alt || '图片内容'}（预览尚未接入）</span>
  )
}
function renderText(text: string, unit?: AssistantRenderUnit): React.JSX.Element {
  return (
    <div data-slot="assistant-render-text">
      <InlineReferenceProvider value={{ canOpenLocalPaths: false }}>
        <AssistantMarkdown
          components={markdownComponents}
          isAnimating={unit?.type === 'text' && unit.streaming === true}
        >
          {text}
        </AssistantMarkdown>
      </InlineReferenceProvider>
    </div>
  )
}

export function EnterpriseChatPanel({
  modelReady,
  disabled = false,
  onSessionInvalid,
  api = window.desktopApp.enterpriseChat
}: {
  modelReady: boolean
  disabled?: boolean
  onSessionInvalid(): void
  api?: DesktopEnterpriseChatApi
}): React.JSX.Element {
  const [roots, setRoots] = useState<readonly EnterpriseChatSnapshot[]>([])
  const [listState, setListState] = useState<'LOADING' | 'READY' | 'UNAVAILABLE'>('LOADING')
  const [error, setError] = useState<EnterpriseChatError | null>(null)
  const [draft, setDraft] = useState('')
  const [workspace, setWorkspace] = useState<EnterpriseWorkspaceSelection | null>(null)
  const [selectingWorkspace, setSelectingWorkspace] = useState(false)
  const workspacePending = useRef(false)
  const [conversation, setConversation] = useState<EnterpriseChatConversation | null>(null)
  const [stopIssued, setStopIssued] = useState(false)
  const [rounds, setRounds] = useState<readonly EnterpriseChatConversation[]>([])
  const allRounds = useRef<readonly EnterpriseChatConversation[]>([])
  const [historyState, setHistoryState] = useState<'READY' | 'LOADING' | 'UNAVAILABLE'>('READY')
  const historyVersion = useRef(0)
  const selectedRequest = useRef<string | null>(null)
  const current = useRef<EnterpriseChatConversation | null>(null)
  const pendingDraft = useRef<{ requestId: string; text: string } | null>(null)
  const stopped = useRef(new Set<string>())
  const mounted = useRef(false)
  const listing = useRef(false)
  const listVersion = useRef(0)
  const invalid = useRef(false)
  const [revoked, setRevoked] = useState(false)
  const onInvalid = useRef(onSessionInvalid)
  useLayoutEffect(() => {
    onInvalid.current = onSessionInvalid
  }, [onSessionInvalid])
  const snapshot = useSyncExternalStore(
    conversation?.subscribe ?? noSubscribe,
    conversation?.getSnapshot ?? noConversation
  )

  const disposeRounds = useCallback((): void => {
    ++historyVersion.current
    for (const round of allRounds.current) round.dispose()
    allRounds.current = []
    current.current = null
    selectedRequest.current = null
  }, [])
  const revoke = useCallback(
    (code: EnterpriseChatError): void => {
      if (invalid.current) return
      invalid.current = true
      setRevoked(true)
      ++listVersion.current
      disposeRounds()
      setRounds([])
      setConversation(null)
      setRoots([])
      setDraft('')
      setWorkspace(null)
      pendingDraft.current = null
      setError(code)
      setListState('UNAVAILABLE')
      onInvalid.current()
    },
    [disposeRounds]
  )
  const choose = useCallback(
    (requestId: string, expectedClientTaskId?: string): void => {
      if (
        invalid.current ||
        current.current?.requestId === requestId ||
        selectedRequest.current === requestId
      )
        return
      disposeRounds()
      selectedRequest.current = requestId
      const version = ++historyVersion.current
      setConversation(null)
      setRounds([])
      setHistoryState('LOADING')
      setError(null)
      void (async () => {
        try {
          const result = enterpriseChatHistoryResultSchema.parse(await api.history({ requestId }))
          if (!mounted.current || invalid.current || version !== historyVersion.current) return
          if (!result.ok) {
            if (enterpriseChatAuthFailed(result.code)) revoke(result.code)
            else {
              setHistoryState('UNAVAILABLE')
              setError(result.code)
              selectedRequest.current = null
            }
            return
          }
          if (
            (expectedClientTaskId && result.clientTaskId !== expectedClientTaskId) ||
            !result.snapshots.some((entry) => entry.requestId === requestId)
          )
            throw new Error('Original workflow missing')
          const next = result.snapshots.map(
            (entry) =>
              new EnterpriseChatConversation(
                entry.requestId,
                api,
                'existing',
                undefined,
                undefined,
                entry
              )
          )
          allRounds.current = next
          current.current = next.at(-1)!
          selectedRequest.current = null
          setRounds(next)
          setConversation(current.current)
          setStopIssued(stopped.current.has(current.current.requestId))
          setHistoryState('READY')
        } catch {
          if (mounted.current && version === historyVersion.current) {
            setHistoryState('UNAVAILABLE')
            setError('NATIVE_UNAVAILABLE')
            selectedRequest.current = null
          }
        }
      })()
    },
    [api, disposeRounds, revoke]
  )
  const readList = useCallback(async (): Promise<void> => {
    if (listing.current || invalid.current) return
    listing.current = true
    const version = ++listVersion.current
    setListState('LOADING')
    setError(null)
    try {
      const result = enterpriseChatListResultSchema.parse(await api.list())
      if (!mounted.current || version !== listVersion.current) return
      if (!result.ok) {
        if (enterpriseChatAuthFailed(result.code)) revoke(result.code)
        else {
          setError(result.code)
          setListState('UNAVAILABLE')
        }
        return
      }
      setRoots(result.snapshots)
      setListState('READY')
      // Original metadata discovery is read-only. Never recreate or continue a native turn.
      if (!current.current && !selectedRequest.current && result.snapshots[0])
        choose(result.snapshots[0].requestId, result.snapshots[0].clientTaskId)
    } catch {
      if (mounted.current && version === listVersion.current) {
        setError('NATIVE_UNAVAILABLE')
        setListState('UNAVAILABLE')
      }
    } finally {
      if (version === listVersion.current) listing.current = false
    }
  }, [api, choose, revoke])
  const invalidateList = useCallback(() => {
    ++listVersion.current
    listing.current = false
  }, [])
  useEffect(() => {
    mounted.current = true
    void Promise.resolve().then(() => {
      if (mounted.current) void readList()
    })
    return () => {
      mounted.current = false
      invalidateList()
      disposeRounds()
    }
  }, [readList, invalidateList, disposeRounds])
  useEffect(() => {
    if (snapshot?.error && enterpriseChatAuthFailed(snapshot.error)) revoke(snapshot.error)
  }, [snapshot?.error, revoke])

  useEffect(() => {
    const pending = pendingDraft.current
    if (
      pending &&
      snapshot?.requestId === pending.requestId &&
      snapshot.business &&
      snapshot.submission === 'RESERVED'
    ) {
      pendingDraft.current = null
      setDraft((value) => (value === pending.text ? '' : value))
    }
  }, [snapshot])

  const business = snapshot?.business
  const canContinue =
    !!conversation &&
    historyState === 'READY' &&
    rounds.length < 64 &&
    !!business?.nativeTurnId &&
    ['COMPLETED', 'FAILED', 'INTERRUPTED'].includes(business.phase) &&
    business.closure?.state === 'CLOSED' &&
    !business.stop &&
    !stopIssued &&
    !snapshot?.stopping &&
    !['PENDING', 'UNCERTAIN', 'UNSUBMITTED'].includes(snapshot?.submission ?? 'UNSUBMITTED') &&
    (!snapshot?.error ||
      (snapshot.replay === 'UNAVAILABLE' && snapshot.error === 'STREAM_UNAVAILABLE'))
  const canEnter =
    !disabled &&
    !revoked &&
    !selectingWorkspace &&
    historyState === 'READY' &&
    ((!conversation && !roots.length) || canContinue)
  const canSubmit =
    canEnter && modelReady && listState === 'READY' && !!draft.trim() && draft.length <= 256000
  const submit = (): void => {
    if (listing.current || workspacePending.current || invalid.current || !canSubmit) return
    const predecessor = current.current?.getSnapshot().business
    if (current.current && (!canContinue || !predecessor)) return
    const next = new EnterpriseChatConversation(
      crypto.randomUUID(),
      api,
      'new',
      undefined,
      predecessor ?? undefined
    )
    allRounds.current = [...allRounds.current, next]
    setRounds(allRounds.current)
    current.current = next
    setConversation(next)
    setStopIssued(false)
    pendingDraft.current = { requestId: next.requestId, text: draft }
    void next.start(draft, predecessor ? undefined : workspace?.id)
  }
  const selectWorkspace = async (
    mode: EnterpriseWorkspaceSelection['mode'] | null
  ): Promise<void> => {
    if (workspacePending.current || disabled || invalid.current || current.current || roots.length)
      return
    workspacePending.current = true
    setSelectingWorkspace(true)
    setWorkspace(null)
    setError(null)
    try {
      const result = enterpriseWorkspaceSelectResultSchema.parse(
        await api.selectWorkspace({ mode })
      )
      if (!mounted.current || invalid.current || current.current) return
      if (!result.ok) {
        if (enterpriseChatAuthFailed(result.code)) revoke(result.code)
        else setError(result.code)
      } else if (result.selection && result.selection.mode !== mode)
        setError('WORKSPACE_UNAVAILABLE')
      else setWorkspace(result.selection)
    } catch {
      if (mounted.current && !invalid.current) setError('WORKSPACE_UNAVAILABLE')
    } finally {
      workspacePending.current = false
      if (mounted.current) setSelectingWorkspace(false)
    }
  }
  const stop = (): void => {
    const active = current.current
    if (
      !active ||
      !active.getSnapshot().business ||
      invalid.current ||
      disabled ||
      stopped.current.has(active.requestId)
    )
      return
    stopped.current.add(active.requestId)
    setStopIssued(true)
    void active.stop()
  }
  return (
    <section
      aria-label="企业聊天"
      className="flex min-h-[32rem] min-w-0 flex-col rounded-xl border bg-background"
    >
      <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <h2 className="font-semibold">企业聊天</h2>
        <button
          type="button"
          className={button}
          disabled={disabled || listState === 'LOADING' || revoked}
          onClick={() => void readList()}
        >
          核对调用列表
        </button>
      </header>
      <div className="grid min-h-0 flex-1 md:grid-cols-[12rem_minmax(0,1fr)]">
        <nav aria-label="原调用" className="space-y-2 border-b p-3 md:border-r md:border-b-0">
          {listState === 'LOADING' && (
            <p role="status" className="text-sm text-muted-foreground">
              正在核对原调用…
            </p>
          )}
          {listState === 'READY' && !roots.length && !conversation && (
            <p className="text-sm text-muted-foreground">尚无原调用记录。</p>
          )}
          {roots.map((root) => (
            <button
              type="button"
              className="block w-full rounded-md border px-2 py-2 text-left text-xs disabled:opacity-50"
              key={root.requestId}
              disabled={disabled || revoked}
              aria-current={business?.clientTaskId === root.clientTaskId ? 'true' : undefined}
              onClick={() => choose(root.requestId, root.clientTaskId)}
            >
              调用 {root.requestId.slice(0, 8)}
              <span className="mt-1 block text-muted-foreground">
                {enterpriseChatPhaseText(root)}
              </span>
            </button>
          ))}
          {conversation && !roots.some((root) => root.requestId === conversation.requestId) && (
            <p className="text-xs">当前调用 {conversation.requestId.slice(0, 8)}</p>
          )}
        </nav>
        <div className="min-w-0 space-y-4 p-4">
          {!conversation && !roots.length && listState === 'READY' && (
            <div aria-label="任务工作区" className="space-y-2 text-sm">
              <p>可选择本次任务的工作区。当前聊天仅支持文本，选择目录不会开始读取或修改文件。</p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className={button}
                  disabled={disabled || revoked || selectingWorkspace}
                  onClick={() => void selectWorkspace('READ_ONLY')}
                >
                  选择只读工作区
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={disabled || revoked || selectingWorkspace}
                  onClick={() => void selectWorkspace('READ_WRITE')}
                >
                  选择可写工作区
                </button>
                {workspace && (
                  <button
                    type="button"
                    className={button}
                    disabled={disabled || revoked || selectingWorkspace}
                    onClick={() => void selectWorkspace(null)}
                  >
                    取消工作区选择
                  </button>
                )}
              </div>
              {selectingWorkspace && <p role="status">正在选择工作区…</p>}
              {workspace && (
                <p>
                  {workspace.root}（{workspace.mode === 'READ_ONLY' ? '只读' : '允许读写'}）
                </p>
              )}
            </div>
          )}
          {business?.workspace && (
            <p aria-label="已绑定工作区" className="text-sm">
              工作区：{business.workspace.root}（
              {business.workspace.mode === 'READ_ONLY' ? '只读' : '允许读写'}）
            </p>
          )}
          {historyState === 'LOADING' && <p role="status">正在读取对话轮次…</p>}
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {enterpriseChatErrorText(error)}
            </p>
          )}
          {snapshot && (
            <>
              <div aria-label="原调用状态" className="space-y-2 rounded-md bg-muted/40 p-3 text-sm">
                <p role="status">
                  {business
                    ? enterpriseChatPhaseText(business)
                    : snapshot.submission === 'PENDING'
                      ? '正在登记原调用，尚未确认执行。'
                      : '原调用登记结果尚未确认，请核对原调用。'}
                </p>
                {business?.rejection && (
                  <p role="alert">{enterpriseChatRejectionText(business.rejection)}</p>
                )}
                <p className="text-xs text-muted-foreground">
                  本轮原生结果、任务结束、上游停止和最终费用分别核对；当前不提供费用结算回执。
                </p>
                {business?.closure && (
                  <p>
                    {
                      {
                        CLOSED: '任务结束已确认，本代计时已停止。',
                        UNCONFIRMED: '任务结束尚未确认，请核对原调用。',
                        REJECTED: '本次结束核对未通过，计时尚未确认停止。'
                      }[business.closure.state]
                    }
                  </p>
                )}
                {business?.stop && (
                  <p>
                    凭据清理回执：
                    {
                      { UNCONFIRMED: '尚未确认', PENDING: '等待核对', CONFIRMED: '已确认' }[
                        business.stop.credentialCleanupState
                      ]
                    }
                    ；上游停止结果未知。
                  </p>
                )}
                {stopIssued && !business?.stop && (
                  <p>停止请求已提交，回执尚未确认；请核对原调用。</p>
                )}
                {snapshot.error && <p role="alert">{enterpriseChatErrorText(snapshot.error)}</p>}
                {snapshot.replay === 'UNAVAILABLE' && (
                  <p>原消息正文不可回放，当前仅能核对原调用元数据。</p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button
                    className={button}
                    type="button"
                    disabled={disabled || revoked}
                    onClick={() => void conversation?.refreshStatus()}
                  >
                    核对原调用
                  </button>
                  <button
                    className={button}
                    type="button"
                    disabled={
                      disabled ||
                      revoked ||
                      snapshot.connection === 'CONNECTING' ||
                      snapshot.submission === 'PENDING'
                    }
                    onClick={() => void conversation?.reconnect()}
                  >
                    恢复原消息
                  </button>
                  <button
                    className={button}
                    type="button"
                    disabled={
                      disabled ||
                      revoked ||
                      !business ||
                      stopIssued ||
                      snapshot.stopping ||
                      !!business?.stop
                    }
                    onClick={stop}
                  >
                    请求停止
                  </button>
                </div>
              </div>
            </>
          )}
          {rounds.length > 0 && (
            <div role="log" aria-label="原调用消息" className="space-y-6 wrap-break-word">
              {rounds.map((round, index) => (
                <EnterpriseRound
                  key={round.requestId}
                  conversation={round}
                  index={index}
                  onAuthFailure={revoke}
                />
              ))}
            </div>
          )}
          {!revoked && (
            <form
              aria-label="调用输入"
              className="space-y-3"
              onSubmit={(event) => {
                event.preventDefault()
                submit()
              }}
            >
              <p className="text-sm">{rounds.length ? '继续对话' : '任务目标'}</p>
              <EnterpriseComposerInput
                value={draft}
                disabled={!canEnter}
                canSubmit={canSubmit}
                onChange={setDraft}
                onSubmit={submit}
              />
              {draft.length > 256000 && (
                <p role="alert" className="text-sm text-destructive">
                  输入超过当前调用长度上限，请缩短后再提交。
                </p>
              )}
              {!modelReady && (
                <p className="text-sm text-muted-foreground">请先核验并选择企业模型。</p>
              )}
              {conversation && !canContinue && (
                <p className="text-sm text-muted-foreground">
                  {rounds.length >= 64
                    ? '当前对话已达到轮次上限。'
                    : '上一轮结束尚未满足继续条件；回执不确定时请核对原调用。'}
                </p>
              )}
              <p className="text-xs text-muted-foreground">
                正文将经企业网关发送到获准模型。当前仅支持文本聊天，暂不支持文件操作或附件。
              </p>
              <button className={button} type="submit" disabled={!canSubmit}>
                {rounds.length > 1 ||
                conversation?.getSnapshot().submission === 'EXISTING' ||
                canContinue
                  ? '继续对话'
                  : '开始调用'}
              </button>
            </form>
          )}
          {roots.length > 0 && (
            <p className="text-xs text-muted-foreground">
              上一轮结束确认后可明确提交下一轮。重新打开、恢复消息和核对状态只读取原记录。
            </p>
          )}
        </div>
      </div>
    </section>
  )
}
function EnterpriseRound({
  conversation,
  index,
  onAuthFailure
}: {
  conversation: EnterpriseChatConversation
  index: number
  onAuthFailure(code: EnterpriseChatError): void
}): React.JSX.Element {
  const snapshot = useSyncExternalStore(conversation.subscribe, conversation.getSnapshot)
  useEffect(() => {
    if (conversation.getSnapshot().submission === 'EXISTING') void conversation.reconnect()
  }, [conversation])
  useEffect(() => {
    if (snapshot.error && enterpriseChatAuthFailed(snapshot.error)) onAuthFailure(snapshot.error)
  }, [snapshot.error, onAuthFailure])
  return (
    <section aria-label={`第 ${index + 1} 轮`} className="space-y-5">
      <p className="text-xs text-muted-foreground">
        第 {index + 1} 轮
        {snapshot.business ? ` · ${enterpriseChatPhaseText(snapshot.business)}` : ''}
      </p>
      {snapshot.replay === 'UNAVAILABLE' && (
        <p className="text-sm text-muted-foreground">
          本轮原消息正文不可回放，保留已核对的轮次状态。
        </p>
      )}
      {snapshot.transcript.messages.map((message) => (
        <EnterpriseMessage key={message.renderId} message={message} snapshot={snapshot} />
      ))}
      {!snapshot.transcript.messages.length && snapshot.originalText && (
        <div data-role="user" className="whitespace-pre-wrap rounded-md bg-muted p-3">
          {snapshot.originalText}
        </div>
      )}
    </section>
  )
}
function EnterpriseMessage({
  message,
  snapshot
}: {
  message: ConversationTranscriptMessage
  snapshot: EnterpriseConversationSnapshot
}): React.JSX.Element {
  if (message.role === 'user')
    return (
      <div
        data-role="user"
        className="ml-auto max-w-[90%] whitespace-pre-wrap rounded-xl bg-muted px-4 py-3 text-sm"
      >
        {message.parts
          .filter((part) => part.type === 'text')
          .map((part) => part.text)
          .join('\n')}
      </div>
    )
  const parts = message.parts as unknown as Record<string, unknown>[]
  const running =
    snapshot.connection === 'ATTACHED' &&
    ['submitted', 'streaming'].includes(snapshot.transcript.status)
  const model = buildAssistantRenderUnits({
    content: parts,
    parts,
    metadata: message.metadata,
    status: { type: running ? 'running' : 'complete' },
    canOpenLocalPaths: false,
    textPhases: message.parts
      .filter((part) => part.type === 'text')
      .map((part) => {
        const phase = readCodexMessageMetadata(part.providerMetadata)?.messagePhase
        return phase === 'commentary' || phase === 'final_answer' ? phase : undefined
      })
  })
  return (
    <div data-role="assistant" className="space-y-3 leading-relaxed">
      {model.units.map((unit) => (
        <ConversationTurnErrorBoundary
          key={unit.key}
          resetKey={`${message.renderId}:${unit.key}`}
          renderUnitKind={unit.type}
        >
          <AssistantRenderUnitView
            unit={unit}
            pendingStatusText="正在处理原调用"
            canOpenLocalPaths={false}
            renderText={renderText}
            readOnly
          />
        </ConversationTurnErrorBoundary>
      ))}
    </div>
  )
}
