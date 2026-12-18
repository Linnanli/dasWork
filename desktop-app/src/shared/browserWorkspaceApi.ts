import { z } from 'zod'

export const BROWSER_WORKSPACE_API_VERSION = 1 as const

const workspaceIdSchema = z.string().min(1).max(256)
const browserViewIdSchema = z.string().min(1).max(256)
export const BROWSER_WORKSPACE_BLANK_URL = 'about:blank' as const
const httpUrlSchema = z
  .string()
  .url()
  .max(32_768)
  .refine((value) => value !== BROWSER_WORKSPACE_BLANK_URL && isBrowserWorkspaceUrl(value), {
    message: 'browser workspace URL must use HTTP or HTTPS'
  })
export const browserWorkspaceUrlSchema = z.union([
  z.literal(BROWSER_WORKSPACE_BLANK_URL),
  httpUrlSchema
])
const httpsUrlSchema = httpUrlSchema.refine((value) => new URL(value).protocol === 'https:', {
  message: 'browser workspace favicon URL must use HTTPS'
})

export const browserWorkspaceIpcChannels = {
  create: 'right-workspace:browser:create',
  navigate: 'right-workspace:browser:navigate',
  setBounds: 'right-workspace:browser:set-bounds',
  goBack: 'right-workspace:browser:go-back',
  goForward: 'right-workspace:browser:go-forward',
  reload: 'right-workspace:browser:reload',
  stop: 'right-workspace:browser:stop',
  show: 'right-workspace:browser:show',
  hide: 'right-workspace:browser:hide',
  destroy: 'right-workspace:browser:destroy',
  list: 'right-workspace:browser:list',
  manage: 'right-workspace:browser:manage',
  control: 'right-workspace:browser:control',
  event: 'right-workspace:browser:event'
} as const

export function isBrowserWorkspaceUrl(value: string): boolean {
  if (value === BROWSER_WORKSPACE_BLANK_URL) return true
  try {
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password
  } catch {
    return false
  }
}

export const browserWorkspaceBoundsSchema = z
  .object({
    x: z.number().int().min(0).max(100_000),
    y: z.number().int().min(0).max(100_000),
    width: z.number().int().min(1).max(100_000),
    height: z.number().int().min(0).max(100_000)
  })
  .strict()
export type BrowserWorkspaceBounds = z.infer<typeof browserWorkspaceBoundsSchema>

export const browserWorkspaceViewStateSchema = z.enum(['loading', 'ready', 'failed', 'destroyed'])
export type BrowserWorkspaceViewState = z.infer<typeof browserWorkspaceViewStateSchema>

export const browserWorkspaceCreateRequestSchema = z
  .object({
    version: z.literal(BROWSER_WORKSPACE_API_VERSION),
    workspaceId: workspaceIdSchema,
    tabId: z.string().startsWith('browser:').max(256).optional(),
    url: browserWorkspaceUrlSchema.optional(),
    bounds: browserWorkspaceBoundsSchema
  })
  .strict()
export type BrowserWorkspaceCreateRequest = z.infer<typeof browserWorkspaceCreateRequestSchema>

export const browserWorkspaceNavigateRequestSchema = z
  .object({
    version: z.literal(BROWSER_WORKSPACE_API_VERSION),
    viewId: browserViewIdSchema,
    url: browserWorkspaceUrlSchema
  })
  .strict()
export type BrowserWorkspaceNavigateRequest = z.infer<typeof browserWorkspaceNavigateRequestSchema>

export const browserWorkspaceSetBoundsRequestSchema = z
  .object({
    version: z.literal(BROWSER_WORKSPACE_API_VERSION),
    viewId: browserViewIdSchema,
    bounds: browserWorkspaceBoundsSchema
  })
  .strict()
export type BrowserWorkspaceSetBoundsRequest = z.infer<
  typeof browserWorkspaceSetBoundsRequestSchema
>

export const browserWorkspaceViewRequestSchema = z
  .object({
    version: z.literal(BROWSER_WORKSPACE_API_VERSION),
    viewId: browserViewIdSchema
  })
  .strict()
export type BrowserWorkspaceViewRequest = z.infer<typeof browserWorkspaceViewRequestSchema>

export const browserWorkspaceListRequestSchema = z
  .object({
    version: z.literal(BROWSER_WORKSPACE_API_VERSION),
    workspaceId: workspaceIdSchema.optional()
  })
  .strict()
export type BrowserWorkspaceListRequest = z.infer<typeof browserWorkspaceListRequestSchema>

const annotationSchema = z.strictObject({
  id: z.string().uuid(),
  label: z.string().min(1).max(256),
  screenshot: z.literal(true).optional(),
  comment: z.string().trim().min(1).max(2000)
})

export type BrowserAnnotation = z.infer<typeof annotationSchema>
export const maxBrowserAnnotations = 8
// Single-note messages retain their existing shape on the chat transport.
const annotationGroup = annotationSchema
  .extend({
    others: z
      .array(annotationSchema)
      .max(maxBrowserAnnotations - 1)
      .optional()
  })
  .refine(
    ({ id, others = [] }) =>
      new Set([id, ...others.map((note) => note.id)]).size === others.length + 1
  )

export const browserReferenceSchema = z
  .object({
    viewId: browserViewIdSchema,
    documentId: z.string().uuid(),
    annotation: annotationGroup.optional(),
    url: httpUrlSchema,
    title: z.string().max(4096).optional()
  })
  .strict()
export type BrowserReference = z.infer<typeof browserReferenceSchema>

export function browserAnnotations(reference?: BrowserReference): BrowserAnnotation[] {
  if (!reference?.annotation) return []
  const { others = [], ...first } = reference.annotation
  return [first, ...others]
}

// A background request names one URL. It never carries a native tab handle.
export const browserTargetSchema = z.union([
  browserReferenceSchema,
  z.strictObject({ background: z.literal(true), url: httpUrlSchema })
])
export type BrowserTarget = z.infer<typeof browserTargetSchema>

const permissionSchema = z.enum(['notifications', 'geolocation'])
export type BrowserPermission = z.infer<typeof permissionSchema>
const promptSchema = z.strictObject({
  id: z.string().uuid(),
  origin: z.string().max(2048),
  permission: permissionSchema
})
export const browserControlSchema = browserWorkspaceViewRequestSchema.extend({
  documentId: z.string().uuid(),
  command: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('resume'), id: z.string().uuid() }),
    z.strictObject({ action: z.literal('release') }),
    z.strictObject({ action: z.literal('detach') }),
    z.strictObject({ action: z.literal('dock') }),
    z.strictObject({ action: z.literal('revokeSite') }),
    z.strictObject({ action: z.literal('permission'), id: z.string().uuid(), allow: z.boolean() }),
    z.strictObject({ action: z.literal('revoke'), permission: permissionSchema }),
    z.strictObject({ action: z.literal('annotate'), screenshot: z.literal(true).optional() }),
    z.strictObject({ action: z.literal('discardScreenshot'), id: z.string().uuid() }),
    z.strictObject({ action: z.literal('reopen'), id: z.string().uuid() })
  ])
})
export type BrowserControl = z.infer<typeof browserControlSchema>
// Only the pick response may carry a preview. Chat requests pass the id and
// explicit screenshot intent, never bytes supplied by the renderer.
export type BrowserSelection = Pick<BrowserAnnotation, 'id' | 'label'> & {
  previewUrl?: string
  previewError?: 'protected' | 'stale' | 'large' | 'unavailable'
}

export const browserManageSchema = z.strictObject({
  version: z.literal(BROWSER_WORKSPACE_API_VERSION),
  command: z.discriminatedUnion('action', [
    z.strictObject({ action: z.literal('list') }),
    z.strictObject({ action: z.enum(['history', 'historyAccess']), enabled: z.boolean() }),
    z.strictObject({ action: z.literal('clearHistory') }),
    z.strictObject({ action: z.literal('cancelDownload'), id: z.string().uuid() })
  ])
})
export type BrowserManage = z.infer<typeof browserManageSchema>
export type BrowserDownload = {
  id: string
  name: string
  received: number
  total: number
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted'
  reason?: string
}
export type BrowserSettings = {
  historyEnabled: boolean
  historyAccess: boolean
  history: { url: string; title: string }[]
  downloads: BrowserDownload[]
}

export const browserWorkspaceViewSnapshotSchema = z
  .object({
    viewId: browserViewIdSchema,
    workspaceId: workspaceIdSchema,
    documentId: z.string().uuid().optional(),
    controlled: z.boolean().optional(),
    operating: z.boolean().optional(),
    siteAllowed: z.boolean().optional(),
    handoffId: z.string().uuid().optional(),
    prompt: promptSchema.optional(),
    permissions: z.array(permissionSchema).optional(),
    tabId: z.string().startsWith('browser:').max(256).optional(),
    url: browserWorkspaceUrlSchema,
    title: z.string().max(4096).optional(),
    faviconUrl: httpsUrlSchema.optional(),
    error: z.string().max(4096).optional(),
    state: browserWorkspaceViewStateSchema,
    loading: z.boolean(),
    visible: z.boolean(),
    detached: z.boolean().optional(),
    bounds: browserWorkspaceBoundsSchema,
    canGoBack: z.boolean(),
    canGoForward: z.boolean(),
    createdAt: z.string().datetime({ offset: true }),
    updatedAt: z.string().datetime({ offset: true })
  })
  .strict()
export type BrowserWorkspaceViewSnapshot = z.infer<typeof browserWorkspaceViewSnapshotSchema>

export const browserWorkspaceListResultSchema = z
  .object({
    version: z.literal(BROWSER_WORKSPACE_API_VERSION),
    views: z.array(browserWorkspaceViewSnapshotSchema)
  })
  .strict()
export type BrowserWorkspaceListResult = z.infer<typeof browserWorkspaceListResultSchema>

export const browserWorkspaceEventSchema = z.discriminatedUnion('type', [
  z
    .object({
      version: z.literal(BROWSER_WORKSPACE_API_VERSION),
      type: z.enum(['created', 'present', 'retained', 'conceal']),
      view: browserWorkspaceViewSnapshotSchema
    })
    .strict(),
  z
    .object({
      version: z.literal(BROWSER_WORKSPACE_API_VERSION),
      type: z.literal('updated'),
      view: browserWorkspaceViewSnapshotSchema
    })
    .strict(),
  z
    .object({
      version: z.literal(BROWSER_WORKSPACE_API_VERSION),
      type: z.enum(['destroyed', 'suspended']),
      view: browserWorkspaceViewSnapshotSchema
    })
    .strict()
])
export type BrowserWorkspaceEvent = z.infer<typeof browserWorkspaceEventSchema>
