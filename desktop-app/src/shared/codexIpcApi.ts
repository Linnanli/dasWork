import {
  pluginConversationContextSchema,
  type PluginConversationContext
} from './pluginConversation'
import { browserTargetSchema, type BrowserTarget } from './browserWorkspaceApi'
import { conversationThreadIdSchema } from './conversationActions'
import { approvalModeKindSchema, type ApprovalModeKind } from './approvalMode'
import type { UIMessage, UIMessageChunk } from 'ai'
import { z } from 'zod'

export * from './composerContext'
export * from './composerContextSearch'
export * from './mcpServerStatus'
export * from './codexFollowUpApi'
export * from './codexApprovalApi'
export * from './localGitApi'
export * from './chatImageApi'

import type {
  ChatImageRequest,
  ChatImageResolveResult,
  ChatImageSaveRequest,
  ChatImageSaveResult
} from './chatImageApi'

import type {
  LocalProject,
  ProjectSelection,
  ProjectState,
  RemoteProject,
  ThreadProjectAssignment,
  WorkspaceRecoveryStatus,
  WorkspaceRootOption
} from './projects/projectTypes'
import {
  type ProjectEditLocalPayload,
  type ProjectRevealPayload,
  projectCreateBlankPayloadSchema,
  projectCreateLocalPayloadSchema,
  projectCreateRemotePayloadSchema,
  projectRenamePayloadSchema,
  projectSelectPayloadSchema,
  projectSelectionSchema
} from './projects/projectSchemas'
import { followUpTurnStartRequestSchema, type FollowUpTurnStartRequest } from './codexFollowUpApi'
import {
  codexApprovalResponseSchema,
  type CodexApprovalRequest,
  type CodexApprovalResponse
} from './codexApprovalApi'
import type { McpServerListRequest, McpServerListResult } from './mcpServerStatus'
import type {
  LocalBranchCheckoutResult,
  LocalBranchSearchResult,
  LocalBranchSummary,
  LocalCommitRequest,
  LocalCommitResult,
  LocalCommitMessageRequest,
  LocalCommitMessageCancellation,
  LocalGitGetPublishStatusRequest,
  LocalGitPublishStatus,
  LocalPushRequest,
  LocalPushResult,
  GitResolveRepositoryTargetRequest,
  GitResolveRepositoryTargetResult,
  LocalGitCommitSummary,
  LocalGitBranchRequest,
  LocalGitBranchSearchRequest,
  LocalGitChangeEvent,
  LocalGitCheckoutBranchRequest,
  LocalGitCreateBranchRequest,
  LocalGitFileDiffResult,
  LocalGitGetReviewSnapshotRequest,
  LocalGitRefreshReviewFilesRequest,
  LocalGitListCommitsRequest,
  LocalGitGetSummaryRequest,
  LocalGitGetFileDiffRequest,
  LocalGitGetReviewApplyCommandRequest,
  LocalGitGetReviewDiffFileContentsRequest,
  LocalGitGetReviewFileContentRequest,
  LocalGitGetTurnDiffFileContentsRequest,
  LocalGitReviewApplyCommand,
  LocalGitReviewSearchResult,
  LocalGitReviewFileContent,
  LocalGitReviewDiffFileContents,
  LocalGitMutationResult,
  LocalGitMergeBase,
  LocalGitResolveMergeBaseRequest,
  LocalGitReviewMutationRequest,
  LocalGitReviewFilesRefresh,
  LocalGitReviewSnapshot,
  LocalGitSearchReviewRequest,
  LocalGitSummary,
  TurnPatchRequest
} from './localGitApi'

export type CodexRunState = 'stopped' | 'starting' | 'ready' | 'stopping' | 'failed'

export type CodexStatus = {
  state: CodexRunState
  binary: string
  startedAt?: string
  lastError?: string
}

export type CodexModel = {
  id: string
  /** Raw model slug, present for locally configured entries. */
  modelId?: string
  displayName: string
  description?: string
  inputModalities: string[]
  isDefault: boolean
}

export type CodexModelList = {
  models: CodexModel[]
  selectedModelId?: string
  unavailableReason?: string
}

export type AddLocalModelInput = {
  platform: 'custom' | 'deepseek'
  baseUrl: string
  fullUrl: boolean
  apiKey: string
  modelId: string
  imageInput: 'auto' | 'supported' | 'unsupported'
  apiMode: 'auto' | 'responses'
}

/** Account-local display facts. Prompts, automation IDs and storage locations stay in Main. */
export type SidebarSchedule =
  | { kind: 'run'; name?: string; unread: boolean }
  | {
      kind: 'heartbeat'
      name?: string
      lastUserAt?: number
      latest?: 'pending' | 'silent' | 'notify'
    }

export type SidebarConversation = {
  id: string
  threadId?: string
  branch?: string
  source?: string
  originConversationId?: string
  title: string | null
  projectAssignment?: ThreadProjectAssignment
  createdAt?: string
  updatedAt?: string
  recencyAt?: string
  schedule?: SidebarSchedule
  archived?: boolean
  unread?: boolean
  running?: boolean
  cwd?: string | null
}

export type SidebarConversationListState = {
  /** Invalidates an open archive on archive/delete. Restores are visible in the active list itself. */
  archiveReloadRevision?: number
  /** Monotonic for the account's current main-process service. */
  revision?: number
  conversations: SidebarConversation[]
  /** Confirmed archives in this account. Absence from conversations alone never proves archival. */
  archivedConversationIds: string[]
  loaded: boolean
  error?: string
}

export type SidebarConversationSearchResult = {
  matches: Array<{ conversationId: string; snippet?: string }>
  failedCount: number
}

export type SidebarBatchArchiveResult = {
  state: SidebarConversationListState
  results: Array<{ conversationId: string; success: boolean; error?: string }>
}

export type SidebarPreferences = z.infer<typeof sidebarPreferencesSchema>

export type SidebarConversationActionPayload = {
  conversationId: string
}

export type SidebarConversationRenamePayload = SidebarConversationActionPayload & {
  title: string
}

export type SidebarConversationOpenResult = {
  conversationId: string
  threadId: string
  archived?: boolean
  title: string | null
  messages: UIMessage[]
  historyRevision?: string | null
  projectAssignment?: ThreadProjectAssignment
  cwd?: string | null
  threadGoalResult?: ThreadGoalLoadResult
  executionRecovery?: WorkbenchExecutionRecovery
}

/** Presentation only. Original execution identities and credentials stay in Main. */
const legacyWorkbenchExecutionRecoverySchema = z
  .object({
    phase: z.enum(['UNKNOWN', 'STOP_REQUESTED', 'COMPLETED', 'FAILED', 'INTERRUPTED']),
    observation: z.enum(['CURRENT', 'UNAVAILABLE']),
    closure: z.enum(['UNCONFIRMED', 'REJECTED']).nullable(),
    credentialCleanup: z.enum(['UNCONFIRMED', 'PENDING', 'CONFIRMED']).nullable(),
    localCacheState: z.enum(['UNCONFIRMED', 'CLEARED']).nullable().optional(),
    upstreamStopState: z.literal('UNKNOWN'),
    costSettlementState: z.literal('UNKNOWN')
  })
  .strict()
export const workbenchExecutionRecoverySchema = z.union([
  z
    .object({
      source: z.literal('native'),
      phase: z.enum(['UNKNOWN', 'STOP_REQUESTED']),
      observation: z.enum(['CURRENT', 'UNAVAILABLE']),
      localCacheState: z.enum(['UNCONFIRMED', 'CLEARED']).nullable()
    })
    .strict(),
  legacyWorkbenchExecutionRecoverySchema.extend({ source: z.literal('legacy').optional() })
])
export type WorkbenchExecutionRecovery = z.infer<typeof workbenchExecutionRecoverySchema>

export type CodexChatRequest = {
  chatId: string
  trigger: 'submit-message' | 'regenerate-message' | 'goal-control'
  messageId?: string
  messages: UIMessage[]
  modelId?: string
  metadata?: unknown
  body?: CodexChatRequestBody
}

/**
 * Renderer-safe collaboration intent. The main process resolves this enum to
 * the complete app-server collaboration mode so renderer code can never send
 * model settings or developer instructions directly.
 */
export type ComposerModeKind = 'default' | 'plan'

export const composerModeKindSchema = z.enum(['default', 'plan'])

export { approvalModeKindSchema, type ApprovalModeKind }

export type ThreadGoalStatus =
  | 'active'
  | 'paused'
  | 'blocked'
  | 'usageLimited'
  | 'budgetLimited'
  | 'complete'

export type ThreadGoalSummary = {
  threadId: string
  objective: string
  status: ThreadGoalStatus
  tokenBudget: number | null
  tokensUsed: number
  timeUsedSeconds: number
  createdAt: number
  updatedAt: number
}

export type ThreadGoalLoadResult =
  | { status: 'loaded'; goal: ThreadGoalSummary | null }
  | { status: 'unsupported' | 'error'; message: string }

export const threadGoalObjectiveSchema = z
  .string()
  .trim()
  .refine((objective) => [...objective].length <= 4_000, {
    message: 'goal objective must be at most 4,000 characters'
  })
  .min(1, 'goal objective is required')

export const threadGoalStatusSchema = z.enum([
  'active',
  'paused',
  'blocked',
  'usageLimited',
  'budgetLimited',
  'complete'
])

export const threadGoalSummarySchema = z.object({
  threadId: z.string().min(1),
  objective: threadGoalObjectiveSchema,
  status: threadGoalStatusSchema,
  tokenBudget: z.number().int().positive().nullable(),
  tokensUsed: z.number().int().nonnegative(),
  timeUsedSeconds: z.number().nonnegative(),
  createdAt: z.number().nonnegative(),
  updatedAt: z.number().nonnegative()
}) satisfies z.ZodType<ThreadGoalSummary>

export const threadGoalDraftSchema = z.object({
  objective: threadGoalObjectiveSchema
})

export type ThreadGoalDraft = z.infer<typeof threadGoalDraftSchema>

/**
 * A Goal mutation for an existing thread. Unlike {@link ThreadGoalDraft},
 * this does not create a visible user message or a normal `turn/start`.
 */
export type ThreadGoalControl = z.infer<typeof threadGoalDraftSchema>

export type SidebarConversationGoalSetPayload = {
  conversationId: string
  objective: string
}

export const sidebarConversationGoalSetPayloadSchema = z.object({
  conversationId: z.string().min(1),
  objective: threadGoalObjectiveSchema
}) satisfies z.ZodType<SidebarConversationGoalSetPayload>

export type CodexChatRequestBody = {
  browserReference?: BrowserTarget
  pluginContext?: PluginConversationContext
  system?: string
  projectSelection?: ProjectSelection
  conversationId?: string
  threadId?: string
  composerModeKind?: ComposerModeKind
  approvalModeKind?: ApprovalModeKind
  threadGoalDraft?: ThreadGoalDraft
  threadGoalControl?: ThreadGoalControl
  retryTerminalTurn?: boolean
  followUpRequest?: FollowUpTurnStartRequest
} & Record<string, unknown>

export const codexChatRequestBodySchema = z
  .object({
    browserReference: browserTargetSchema.optional(),
    pluginContext: pluginConversationContextSchema.optional(),
    system: z.string().optional(),
    projectSelection: projectSelectionSchema.optional(),
    conversationId: z.string().min(1).optional(),
    threadId: z.string().min(1).optional(),
    composerModeKind: composerModeKindSchema.optional(),
    approvalModeKind: approvalModeKindSchema.optional(),
    threadGoalDraft: threadGoalDraftSchema.optional(),
    threadGoalControl: threadGoalDraftSchema.optional(),
    retryTerminalTurn: z.literal(true).optional(),
    followUpRequest: followUpTurnStartRequestSchema.optional()
  })
  .strict() satisfies z.ZodType<CodexChatRequestBody>

export type CodexTurnLifecycleEvent =
  | {
      type: 'turn-started'
      sequence: number
      threadId: string
      turnId: string
    }
  | {
      type: 'item-started' | 'item-completed'
      sequence: number
      threadId: string
      turnId: string
      itemId: string
      itemType: string
      clientUserMessageId?: string
      compareKey?: string
      /** Desktop journal payload for an acknowledged steer, including during reattachment. */
      steeringMessage?: UIMessage
    }
  | {
      type: 'turn-completed'
      sequence: number
      threadId: string
      turnId: string
      outcome: 'completed' | 'interrupted' | 'failed'
    }

/**
 * Stable, renderer-safe reasons why an established recovery stream cannot be
 * resumed.  These codes are a control-plane contract; `message` is only for
 * display and must not be used to infer the recovery outcome.
 */
export type CodexChatStreamFailureCode =
  | 'run-unavailable'
  | 'run-mismatch'
  | 'journal-unavailable'
  | 'unknown-recovery'

export type CodexChatStreamFailure = {
  readonly code: CodexChatStreamFailureCode
  readonly message: string
}

export type CodexChatStreamError = string | CodexChatStreamFailure

const codexChatStreamFailureSchema = z.object({
  code: z.enum(['run-unavailable', 'run-mismatch', 'journal-unavailable', 'unknown-recovery']),
  message: z.string()
}) satisfies z.ZodType<CodexChatStreamFailure>

const codexChatStreamErrorSchema = z.union([
  z.string(),
  codexChatStreamFailureSchema
]) satisfies z.ZodType<CodexChatStreamError>

export type CodexChatStreamEvent =
  | { type: 'thread-bound'; threadId: string }
  | { type: 'turn-lifecycle'; event: CodexTurnLifecycleEvent }
  | { type: 'mode-applied'; threadId: string; modeKind: ComposerModeKind }
  | { type: 'thread-goal'; threadId: string; goal: ThreadGoalSummary | null }
  | { type: 'chunk'; chunk: UIMessageChunk }
  | { type: 'resync-required'; reason: 'journal-overflow' }
  | { type: 'finish'; threadId?: string }
  | { type: 'aborted' }
  | { type: 'error'; error: CodexChatStreamError }

/**
 * The MessagePort wire format for a run event. `sequence` is monotonic within
 * one run so a renderer can discard replayed events and detect a lost range.
 */
export type CodexChatStreamEnvelope = {
  readonly runId: string
  readonly sequence: number
  readonly event: CodexChatStreamEvent
}

export type CodexChatPortMessage = CodexChatStreamEnvelope | CodexChatStreamEvent

export type CodexChatTerminalEvent = Extract<
  CodexChatStreamEvent,
  { type: 'finish' | 'aborted' | 'error' }
>

/** The outcome of attaching a replacement MessagePort to a known run. */
export type CodexChatAttachResult =
  | { readonly status: 'attached' }
  | { readonly status: 'run-unavailable' }
  | { readonly status: 'run-mismatch' }
  | { readonly status: 'journal-unavailable' }

export type CodexChatRunDescriptor = {
  readonly runId: string
  readonly conversationId: string
  /** Main retains terminal runs briefly for a disconnected port to replay. */
  readonly state: 'active' | 'terminal'
  /** Distinguishes a long-running Goal from a regular one-turn chat stream. */
  readonly runKind: 'single-turn' | 'goal'
  readonly threadId?: string
  readonly lastSequence: number
}

/**
 * A renderer-safe baseline for rebuilding a local conversation before a
 * newly-created thread has durable history. Main owns this only for the
 * active/terminal replay window; the app-server history remains authoritative.
 */
export type CodexChatRecoverySnapshot = {
  readonly run: CodexChatRunDescriptor
  /** A replay from another window never owns this window's draft, even with identical text. */
  readonly startedHere?: boolean
  readonly baseMessages: readonly UIMessage[]
}

/**
 * A terminal signal sent over regular Electron IPC when the stream MessagePort
 * has already failed. Chunks intentionally remain MessagePort-only.
 */
export type CodexChatTerminalFallback = {
  streamId: string
  terminal: CodexChatTerminalEvent
}

export type CodexChatControlMessage =
  | { type: 'abort'; runId?: string }
  | { type: 'thread-bound-ack'; threadId: string }

export type CodexChatStreamCallbacks = {
  onThreadBound(threadId: string): void
  onTurnLifecycle?(event: CodexTurnLifecycleEvent): void
  onModeApplied?(threadId: string, modeKind: ComposerModeKind): void
  onThreadGoal?(threadId: string, goal: ThreadGoalSummary | null): void
  onChunk(chunk: UIMessageChunk): void
  onFinish(threadId?: string): void
  onAbort(): void
  onError(error: CodexChatStreamError): void
}

export const codexChatStreamEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('thread-bound'), threadId: z.string().min(1) }),
  z.object({
    type: z.literal('turn-lifecycle'),
    event: z.discriminatedUnion('type', [
      z.object({
        type: z.literal('turn-started'),
        sequence: z.number().int().nonnegative(),
        threadId: z.string().min(1),
        turnId: z.string().min(1)
      }),
      z.object({
        type: z.enum(['item-started', 'item-completed']),
        sequence: z.number().int().nonnegative(),
        threadId: z.string().min(1),
        turnId: z.string().min(1),
        itemId: z.string().min(1),
        itemType: z.string().min(1),
        clientUserMessageId: z.string().min(1).optional(),
        compareKey: z.string().min(1).optional(),
        steeringMessage: z
          .custom<UIMessage>((value) => isUiMessage(value) && value.role === 'user')
          .optional()
      }),
      z.object({
        type: z.literal('turn-completed'),
        sequence: z.number().int().nonnegative(),
        threadId: z.string().min(1),
        turnId: z.string().min(1),
        outcome: z.enum(['completed', 'interrupted', 'failed'])
      })
    ])
  }),
  z.object({
    type: z.literal('mode-applied'),
    threadId: z.string().min(1),
    modeKind: composerModeKindSchema
  }),
  z.object({
    type: z.literal('thread-goal'),
    threadId: z.string().min(1),
    goal: threadGoalSummarySchema.nullable()
  }),
  z.object({ type: z.literal('chunk'), chunk: z.custom<UIMessageChunk>(isUiMessageChunk) }),
  z.object({ type: z.literal('resync-required'), reason: z.literal('journal-overflow') }),
  z.object({ type: z.literal('finish'), threadId: z.string().min(1).optional() }),
  z.object({ type: z.literal('aborted') }),
  z.object({ type: z.literal('error'), error: codexChatStreamErrorSchema })
]) satisfies z.ZodType<CodexChatStreamEvent>

export const codexChatStreamEnvelopeSchema = z.object({
  runId: z.string().min(1),
  sequence: z.number().int().positive(),
  event: codexChatStreamEventSchema
}) satisfies z.ZodType<CodexChatStreamEnvelope>

export const codexChatTerminalEventSchema = z.union([
  z.object({ type: z.literal('finish'), threadId: z.string().min(1).optional() }),
  z.object({ type: z.literal('aborted') }),
  z.object({ type: z.literal('error'), error: codexChatStreamErrorSchema })
]) satisfies z.ZodType<CodexChatTerminalEvent>

export const codexChatControlMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('abort'), runId: z.string().min(1).optional() }),
  z.object({ type: z.literal('thread-bound-ack'), threadId: z.string().min(1) })
]) satisfies z.ZodType<CodexChatControlMessage>

export type CodexOpenLocalPathPayload = {
  path: string
  line?: number
  cwd?: string
}

export type CodexExistingLocalPathsPayload = {
  paths: CodexOpenLocalPathPayload[]
}

export type CodexExistingLocalPathsResult = {
  existingPaths: CodexOpenLocalPathPayload[]
}

export type LocalContextReference =
  | {
      kind: 'file' | 'folder'
      path: string
      label: string
      fileUrl: string
      capabilityToken?: string
      artifactPreviewToken?: string
    }
  | {
      kind: 'image'
      path: string
      label: string
      mediaType: string
      previewUrl: string
      capabilityToken?: string
    }

export type LocalContextPickerKind = 'filesAndFolders'

export type LocalContextPickerPayload = {
  kind: LocalContextPickerKind
}

export const codexChatRequestSchema = z.object({
  chatId: z.string().min(1),
  trigger: z.enum(['submit-message', 'regenerate-message', 'goal-control']),
  messageId: z.string().optional(),
  messages: z.array(z.custom<UIMessage>(isUiMessage)),
  modelId: z.string().min(1).optional(),
  metadata: z.unknown().optional(),
  body: codexChatRequestBodySchema.optional()
}) satisfies z.ZodType<CodexChatRequest>

export type CodexChatStartPayload = {
  streamId: string
  request: CodexChatRequest
}

export type CodexChatPortDetachedPayload = {
  streamId: string
  chatId: string
}

/** A renderer can attach to a still-running main-process turn after reload. */
export type CodexChatAttachPayload = {
  streamId: string
  conversationId: string
  runId?: string
  afterSequence?: number
}

export const codexChatStartPayloadSchema = z.object({
  streamId: z.string().min(1),
  request: codexChatRequestSchema
}) satisfies z.ZodType<CodexChatStartPayload>

export const codexChatPortDetachedPayloadSchema = z.object({
  streamId: z.string().min(1),
  chatId: z.string().min(1)
}) satisfies z.ZodType<CodexChatPortDetachedPayload>

export const codexChatAttachPayloadSchema = z.object({
  streamId: z.string().min(1),
  conversationId: z.string().min(1),
  runId: z.string().min(1).optional(),
  afterSequence: z.number().int().nonnegative().optional()
}) satisfies z.ZodType<CodexChatAttachPayload>

export const codexChatTerminalFallbackSchema = z.object({
  streamId: z.string().min(1),
  terminal: codexChatTerminalEventSchema
}) satisfies z.ZodType<CodexChatTerminalFallback>

export const codexRespondApprovalPayloadSchema = z.object({
  requestId: z.string().min(1),
  response: codexApprovalResponseSchema
})

export const codexSnoozeApprovalAutoResolutionPayloadSchema = z
  .object({ requestId: z.string().min(1) })
  .strict()

export const codexSetSelectedModelPayloadSchema = z.object({
  modelId: z.string().min(1)
})

export const addLocalModelInputSchema = z
  .object({
    platform: z.enum(['custom', 'deepseek']),
    baseUrl: z.string().trim().url(),
    fullUrl: z.boolean(),
    apiKey: z.string().trim().min(1),
    modelId: z.string().trim().min(1),
    imageInput: z.enum(['auto', 'supported', 'unsupported']),
    apiMode: z.enum(['auto', 'responses'])
  })
  .strict() satisfies z.ZodType<AddLocalModelInput>

export const codexOpenExternalHttpUrlPayloadSchema = z.object({
  url: z.string().url().refine(isExternalHttpUrl, 'external URL must be http(s)')
})

export const codexOpenLocalPathPayloadSchema = z
  .object({
    path: z.string().min(1),
    line: z.number().int().min(1).optional(),
    cwd: z.string().min(1).optional()
  })
  .superRefine((value, context) => {
    if (isSafeLocalOpenPath(value.path)) {
      if (value.cwd !== undefined && !isSafeLocalOpenPath(value.cwd)) {
        context.addIssue({
          code: 'custom',
          path: ['cwd'],
          message: 'cwd must be an absolute local path'
        })
      }
      return
    }

    if (!isSafeLocalRelativePath(value.path)) {
      context.addIssue({
        code: 'custom',
        path: ['path'],
        message: 'path must be a local path'
      })
    }

    if (value.cwd === undefined || !isSafeLocalOpenPath(value.cwd)) {
      context.addIssue({
        code: 'custom',
        path: ['cwd'],
        message: 'relative paths require an absolute local cwd'
      })
    }
  }) satisfies z.ZodType<CodexOpenLocalPathPayload>

export const codexExistingLocalPathsPayloadSchema = z
  .object({
    paths: z.array(codexOpenLocalPathPayloadSchema).min(1).max(64)
  })
  .strict() satisfies z.ZodType<CodexExistingLocalPathsPayload>

export const sidebarDropPayloadSchema = z
  .object({
    paths: z.array(z.string().min(1).max(4096).refine(isSafeLocalOpenPath)).min(1).max(32)
  })
  .strict()

export const localContextPickerPayloadSchema = z.object({
  kind: z.literal('filesAndFolders')
}) satisfies z.ZodType<LocalContextPickerPayload>

const localContextPathSchema = z.object({
  path: z.string().min(1).refine(isSafeLocalOpenPath, 'path must be an absolute local path'),
  label: z.string().min(1)
})

const localContextFileSystemPathSchema = localContextPathSchema.extend({
  fileUrl: z.string().refine(isLocalFileUrl, 'file URL must use the file: scheme'),
  capabilityToken: z.string().min(1).optional(),
  artifactPreviewToken: z.string().min(16).optional()
})

export const localContextReferenceSchema = z.discriminatedUnion('kind', [
  localContextFileSystemPathSchema.extend({ kind: z.literal('file') }),
  localContextFileSystemPathSchema.extend({ kind: z.literal('folder') }),
  localContextPathSchema.extend({
    kind: z.literal('image'),
    mediaType: z.string().regex(/^image\//u, 'media type must be an image'),
    previewUrl: z
      .string()
      .regex(/^app:\/\/fs\/@fs\//u, 'preview URL must use the local media protocol'),
    capabilityToken: z.string().min(1).optional()
  })
]) satisfies z.ZodType<LocalContextReference>

export const localContextReferenceListSchema = z.array(localContextReferenceSchema)

export const sidebarConversationActionPayloadSchema = z.object({
  conversationId: z.string().min(1)
})

export const sidebarConversationOpenPayloadSchema = sidebarConversationActionPayloadSchema.extend({
  readOnly: z.literal(true).optional()
})

export type SidebarConversationOpenPayload = z.infer<typeof sidebarConversationOpenPayloadSchema>

// Local links name a single native thread. They cannot carry actions, paths or draft text.
export const conversationWindowTargetSchema = z
  .object({ conversationId: conversationThreadIdSchema })
  .strict()
export const conversationWindowNavigationSchema = z.union([
  conversationWindowTargetSchema.extend({ kind: z.literal('open') }),
  z.object({ kind: z.literal('unavailable') }).strict(),
  z.null()
])
export type ConversationWindowNavigation = z.infer<typeof conversationWindowNavigationSchema>

export const conversationRunStartedSchema = z
  .object({
    conversationId: z.string().min(1),
    threadId: z.string().min(1).optional(),
    runId: z.string().uuid()
  })
  .strict()
export type ConversationRunStarted = z.infer<typeof conversationRunStartedSchema>

export const sidebarConversationSearchPayloadSchema = z
  .object({ query: z.string().trim().max(512) })
  .strict()

export const sidebarBatchArchivePayloadSchema = z
  .object({ conversationIds: z.array(z.string().min(1).max(128)).min(1).max(10000) })
  .strict()

export const sidebarConversationRenamePayloadSchema = sidebarConversationActionPayloadSchema.extend(
  {
    title: z.string().trim().min(1).max(120)
  }
)

export const sidebarConversationOpenResultSchema = z.object({
  conversationId: z.string().min(1),
  threadId: z.string().min(1),
  archived: z.boolean().optional(),
  title: z.string().nullable(),
  messages: z.array(z.custom<UIMessage>(isUiMessage)),
  historyRevision: z.string().nullable().optional(),
  projectAssignment: z.custom<ThreadProjectAssignment>().optional(),
  cwd: z.string().nullable().optional(),
  threadGoalResult: z
    .discriminatedUnion('status', [
      z.object({ status: z.literal('loaded'), goal: threadGoalSummarySchema.nullable() }),
      z.object({ status: z.literal('unsupported'), message: z.string().min(1) }),
      z.object({ status: z.literal('error'), message: z.string().min(1) })
    ])
    .optional()
}) satisfies z.ZodType<SidebarConversationOpenResult>

const sidebarItemIds = z.array(z.string().min(1).max(4096)).max(10000)
const sidebarOrderSchema = z.enum(['manual', 'updated_at', 'created_at'])
export const sidebarPreferencesSchema = z
  .object({
    organizeMode: z.enum(['project', 'recent-projects', 'chronological', 'connection']),
    sortKey: sidebarOrderSchema,
    collapsedSectionIds: sidebarItemIds,
    collapsedGroupIds: sidebarItemIds,
    width: z.number().int().min(240).max(520).optional(),
    collapsed: z.boolean().optional(),
    includeProjectChats: z.boolean().optional(),
    activityShowPriority: z.boolean().optional(),
    activityShowPinned: z.boolean().optional(),
    activityShowScheduled: z.boolean().optional(),
    activityHintDismissed: z.boolean().optional(),
    pinned: sidebarItemIds.optional(),
    pinOrder: sidebarOrderSchema.optional(),
    order: sidebarItemIds.optional(),
    chatOrder: sidebarItemIds.optional(),
    sections: z
      .array(
        z
          .object({
            id: z.string().min(1).max(128),
            title: z.string().trim().min(1).max(100),
            items: sidebarItemIds,
            sort: sidebarOrderSchema.optional()
          })
          .strict()
      )
      .max(128)
      .optional(),
    readMarks: z
      .array(
        z
          .object({
            id: z.string().min(1).max(256),
            unread: z.boolean(),
            updatedAt: z.string().max(64).optional()
          })
          .strict()
      )
      .max(10000)
      .optional()
  })
  .strict()

// Windows can edit the same collection concurrently. Only send the changed
// items over the existing preferences channel, never a captured section array.
const sectionId = z.string().min(1).max(128)
const sectionTitle = z.string().trim().min(1).max(100)
const position = z.string().min(1).max(4096).optional()
export const sidebarPreferencesPatchSchema = sidebarPreferencesSchema
  .omit({
    sections: true,
    pinned: true,
    order: true,
    chatOrder: true,
    collapsedGroupIds: true,
    collapsedSectionIds: true
  })
  .partial()
  .extend({
    collapse: z
      .object({ sectionId: position, groupId: position, collapsed: z.boolean() })
      .strict()
      .refine((change) => change.groupId || change.sectionId)
      .optional(),
    reorder: z
      .object({
        kind: z.enum(['chat', 'project']),
        ids: sidebarItemIds,
        keys: sidebarItemIds,
        before: position
      })
      .strict()
      .optional(),
    pin: z
      .object({ keys: sidebarItemIds, value: z.boolean(), before: position })
      .strict()
      .optional(),
    section: z
      .discriminatedUnion('type', [
        z
          .object({
            type: z.literal('create'),
            id: sectionId,
            title: sectionTitle,
            keys: sidebarItemIds
          })
          .strict(),
        z.object({ type: z.literal('rename'), id: sectionId, title: sectionTitle }).strict(),
        z.object({ type: z.literal('remove'), id: sectionId }).strict(),
        z
          .object({ type: z.literal('reorder'), id: sectionId, before: sectionId.optional() })
          .strict(),
        z
          .object({
            type: z.literal('assign'),
            id: sectionId.optional(),
            keys: sidebarItemIds,
            before: position
          })
          .strict()
      ])
      .optional()
  })
export type SidebarPreferencesPatch = z.infer<typeof sidebarPreferencesPatchSchema>

export type DesktopCodexApi = {
  getStatus(): Promise<CodexStatus>
  listModels(): Promise<CodexModelList>
  addLocalModel(input: AddLocalModelInput): Promise<CodexModelList>
  listMcpServers(input: McpServerListRequest): Promise<McpServerListResult>
  setSelectedModel(modelId: string): Promise<{ selectedModelId: string }>
  listPendingApprovals?(): Promise<CodexApprovalRequest[]>
  respondApproval(requestId: string, response: CodexApprovalResponse): Promise<void>
  snoozeApprovalAutoResolution?(requestId: string): Promise<boolean>
  openExternalHttpUrl(url: string): Promise<void>
  openLocalPath(input: CodexOpenLocalPathPayload): Promise<void>
  revealLocalPath(input: CodexOpenLocalPathPayload): Promise<void>
  listExistingLocalPaths(
    input: CodexExistingLocalPathsPayload
  ): Promise<CodexExistingLocalPathsResult>
  resolveDroppedFiles(files: File[]): Promise<LocalContextReference[]>
  pickLocalContext(kind: LocalContextPickerKind): Promise<LocalContextReference[]>
  resolveImageSource(input: ChatImageRequest): Promise<ChatImageResolveResult>
  saveImage(input: ChatImageSaveRequest): Promise<ChatImageSaveResult>
  onStatusChange(callback: (status: CodexStatus) => void): () => void
  onApprovalRequest(callback: (request: CodexApprovalRequest) => void): () => void
  onApprovalSettled?(callback: (requestId: string) => void): () => void
}

export type DesktopCodexChatApi = {
  startChatStream(request: CodexChatRequest, callbacks: CodexChatStreamCallbacks): string
  getActiveRun?(conversationId: string): Promise<CodexChatRunDescriptor | null>
  getActiveRuns?(): Promise<CodexChatRunDescriptor[]>
  getActiveSnapshot?(conversationId: string): Promise<CodexChatRecoverySnapshot | null>
  attachChatStream?(
    conversationId: string,
    callbacks: CodexChatStreamCallbacks,
    expectedRunId?: string
  ): Promise<string | null>
  abortChatStream(streamId: string): void
}

export type DesktopConversationsApi = {
  openInNewWindow(input: SidebarConversationActionPayload): Promise<void>
  copyLocalLink(input: SidebarConversationActionPayload): Promise<void>
  takeWindowNavigation(): Promise<ConversationWindowNavigation>
  onWindowNavigation(callback: () => void): () => void
  onRunStarted(callback: (event: ConversationRunStarted) => void): () => void
  getConversationList(): Promise<SidebarConversationListState>
  getArchivedConversations(): Promise<SidebarConversationListState>
  searchConversations(
    input: z.infer<typeof sidebarConversationSearchPayloadSchema>
  ): Promise<SidebarConversationSearchResult>
  archiveConversations(
    input: z.infer<typeof sidebarBatchArchivePayloadSchema>
  ): Promise<SidebarBatchArchiveResult>
  refreshConversationList(): Promise<SidebarConversationListState>
  openConversation(input: SidebarConversationOpenPayload): Promise<SidebarConversationOpenResult>
  getConversationGoal(input: SidebarConversationActionPayload): Promise<ThreadGoalLoadResult>
  setConversationGoal(input: SidebarConversationGoalSetPayload): Promise<ThreadGoalSummary>
  clearConversationGoal(input: SidebarConversationActionPayload): Promise<boolean>
  archiveConversation(
    input: SidebarConversationActionPayload
  ): Promise<SidebarConversationListState>
  unarchiveConversation(
    input: SidebarConversationActionPayload
  ): Promise<SidebarConversationListState>
  renameConversation(input: SidebarConversationRenamePayload): Promise<SidebarConversationListState>
  interruptConversation(input: SidebarConversationActionPayload): Promise<void>
  getPreferences(): Promise<SidebarPreferences>
  setPreferences(input: SidebarPreferencesPatch): Promise<SidebarPreferences>
  onPreferencesChange?(callback: (preferences: SidebarPreferences) => void): () => void
  onConversationListChange(callback: (state: SidebarConversationListState) => void): () => void
}

export type ProjectCreateLocalPayload = z.infer<typeof projectCreateLocalPayloadSchema>
export type ProjectCreateBlankPayload = z.infer<typeof projectCreateBlankPayloadSchema>
export type ProjectCreateRemotePayload = z.infer<typeof projectCreateRemotePayloadSchema>
export type ProjectRenamePayload = z.infer<typeof projectRenamePayloadSchema>

export type ProjectCreateBlankResult = {
  option: WorkspaceRootOption
  state: ProjectState
}

export type ProjectCreateLocalResult = {
  project: LocalProject
  state: ProjectState
}

export type WorkspaceRecoveryPayload = {
  conversationId: string
  threadId?: string
}

export const workspaceRecoveryPayloadSchema = z.object({
  conversationId: z.string().min(1),
  threadId: z.string().min(1).optional()
}) satisfies z.ZodType<WorkspaceRecoveryPayload>

export type DesktopProjectsApi = {
  getState(): Promise<ProjectState>
  pickWorkspaceRoot(): Promise<WorkspaceRootOption | null>
  pickProjectSources(): Promise<string[]>
  editLocalProject(input: ProjectEditLocalPayload): Promise<ProjectState>
  revealProject(input: ProjectRevealPayload): Promise<void>
  createBlankProject(input: ProjectCreateBlankPayload): Promise<ProjectCreateBlankResult>
  createLocalProject(input: ProjectCreateLocalPayload): Promise<ProjectCreateLocalResult>
  createRemoteProject(input: ProjectCreateRemotePayload): Promise<RemoteProject>
  selectProject(input: ProjectSelection): Promise<ProjectState>
  removeProject(input: ProjectSelection): Promise<ProjectState>
  renameProject(input: ProjectRenamePayload): Promise<ProjectState>
  getWorkspaceRecovery(input: WorkspaceRecoveryPayload): Promise<WorkspaceRecoveryStatus>
  restoreWorkspace(input: WorkspaceRecoveryPayload): Promise<WorkspaceRecoveryStatus>
  onStateChange(callback: (state: ProjectState) => void): () => void
}

export type DesktopGitApi = {
  resolveRepositoryTarget(
    input: GitResolveRepositoryTargetRequest
  ): Promise<GitResolveRepositoryTargetResult>
  getSummary(input: LocalGitGetSummaryRequest): Promise<LocalGitSummary>
  listCommits(input: LocalGitListCommitsRequest): Promise<LocalGitCommitSummary[]>
  getReviewSnapshot(input: LocalGitGetReviewSnapshotRequest): Promise<LocalGitReviewSnapshot>
  refreshReviewFiles(input: LocalGitRefreshReviewFilesRequest): Promise<LocalGitReviewFilesRefresh>
  getFileDiff(input: LocalGitGetFileDiffRequest): Promise<LocalGitFileDiffResult>
  getReviewApplyCommand(
    input: LocalGitGetReviewApplyCommandRequest
  ): Promise<LocalGitReviewApplyCommand>
  getReviewDiffFileContents(
    input: LocalGitGetReviewDiffFileContentsRequest
  ): Promise<LocalGitReviewDiffFileContents>
  getTurnDiffFileContents(
    input: LocalGitGetTurnDiffFileContentsRequest
  ): Promise<LocalGitReviewDiffFileContents>
  getReviewFileContent(
    input: LocalGitGetReviewFileContentRequest
  ): Promise<LocalGitReviewFileContent>
  searchReview(input: LocalGitSearchReviewRequest): Promise<LocalGitReviewSearchResult>
  applyReviewAction(input: LocalGitReviewMutationRequest): Promise<LocalGitMutationResult>
  applyTurnPatch(input: TurnPatchRequest): Promise<LocalGitMutationResult>
  listBranches(input: LocalGitBranchRequest): Promise<LocalBranchSummary>
  searchBranches(input: LocalGitBranchSearchRequest): Promise<LocalBranchSearchResult[]>
  resolveMergeBase(input: LocalGitResolveMergeBaseRequest): Promise<LocalGitMergeBase>
  createBranch(input: LocalGitCreateBranchRequest): Promise<LocalBranchCheckoutResult>
  checkoutBranch(input: LocalGitCheckoutBranchRequest): Promise<LocalBranchCheckoutResult>
  commitChanges(input: LocalCommitRequest): Promise<LocalCommitResult>
  cancelCommitMessage(input: LocalCommitMessageRequest): Promise<LocalCommitMessageCancellation>
  getPublishStatus(input: LocalGitGetPublishStatusRequest): Promise<LocalGitPublishStatus>
  pushChanges(input: LocalPushRequest): Promise<LocalPushResult>
  subscribe(callback: (event: LocalGitChangeEvent) => void): () => void
}

export {
  projectCreateBlankPayloadSchema,
  projectCreateLocalPayloadSchema,
  projectCreateRemotePayloadSchema,
  projectRenamePayloadSchema,
  projectSelectPayloadSchema
}

export function isExternalHttpUrl(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:'
  } catch {
    return false
  }
}

export function isSafeLocalOpenPath(value: string): boolean {
  if (value.includes('\0')) return false
  if (value.startsWith('//') || value.startsWith('\\\\')) return false
  if (value.startsWith('/')) return true
  return /^[A-Za-z]:[\\/]/.test(value)
}

function isLocalFileUrl(value: string): boolean {
  try {
    return new URL(value).protocol === 'file:'
  } catch {
    return false
  }
}

function isSafeLocalRelativePath(value: string): boolean {
  if (value.includes('\0')) return false
  if (value.startsWith('//') || value.startsWith('\\\\')) return false
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/u.test(value)) return false
  return true
}

function isUiMessage(value: unknown): value is UIMessage {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const message = value as { id?: unknown; role?: unknown; parts?: unknown }
  return (
    typeof message.id === 'string' &&
    message.id.length > 0 &&
    (message.role === 'system' || message.role === 'user' || message.role === 'assistant') &&
    Array.isArray(message.parts) &&
    message.parts.every(isUiMessagePart)
  )
}

function isUiMessagePart(value: unknown): boolean {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const part = value as { type?: unknown }
  return typeof part.type === 'string' && part.type.length > 0
}

function isUiMessageChunk(value: unknown): value is UIMessageChunk {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const chunk = value as { type?: unknown }
  return typeof chunk.type === 'string' && chunk.type.length > 0
}
