import { z } from 'zod'

import { fileWorkspaceRelativePathSchema } from './fileWorkspaceApi'

export const ARTIFACT_PREVIEW_API_VERSION = 1 as const
export const ARTIFACT_PREVIEW_MAX_BYTES = 40 * 1024 * 1024

export type OfficeArtifactFormat = 'docx' | 'xlsx' | 'pptx'
export type ArtifactPreviewFormat = OfficeArtifactFormat | 'pdf'

export function artifactPreviewFormat(path: string): ArtifactPreviewFormat | undefined {
  const name = path.trim().split(/[/\\]/u).at(-1) ?? ''
  if (name.length > 4 && /\.pdf$/iu.test(name)) return 'pdf'
  return officeArtifactFormat(name)
}

export function officeArtifactFormat(path: string): OfficeArtifactFormat | undefined {
  const name = path.trim().split(/[/\\]/u).at(-1) ?? ''
  const extension = name.slice(-4).toLowerCase()
  if (
    name.length > 5 &&
    (extension === 'docx' || extension === 'xlsx' || extension === 'pptx') &&
    name.at(-5) === '.'
  ) {
    return extension
  }
  return undefined
}

const sourceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16,256}$/u)
const previewSourceFragment = '#daswork-preview='

/** The opaque reference only selects an already authorized source. File sends still use the path. */
export function fileUrlWithPreviewSource(fileUrl: string, sourceId: string): string {
  const url = new URL(fileUrl)
  url.hash = `${previewSourceFragment}${sourceIdSchema.parse(sourceId)}`
  return url.href
}

export function previewSourceIdFromFileUrl(fileUrl: unknown): string | undefined {
  if (typeof fileUrl !== 'string' || !fileUrl.startsWith('file:')) return undefined
  const hash = URL.parse(fileUrl)?.hash
  if (!hash?.startsWith(previewSourceFragment)) return undefined
  return sourceIdSchema.safeParse(hash.slice(previewSourceFragment.length)).data
}
const rootIdSchema = z.string().min(1).max(512)
const opaqueCapabilitySchema = z.string().regex(/^[A-Za-z0-9_-]{16,512}$/u)

const requestBaseSchema = z.object({ version: z.literal(ARTIFACT_PREVIEW_API_VERSION) }).strict()

export const artifactPreviewRegisterWorkspaceSourceRequestSchema = requestBaseSchema
  .extend({ rootId: rootIdSchema, path: fileWorkspaceRelativePathSchema })
  .strict()
export type ArtifactPreviewRegisterWorkspaceSourceRequest = z.infer<
  typeof artifactPreviewRegisterWorkspaceSourceRequestSchema
>

export const artifactPreviewRegisterAuthorizedLocalSourceRequestSchema = requestBaseSchema
  .extend({ capabilityToken: opaqueCapabilitySchema })
  .strict()
export type ArtifactPreviewRegisterAuthorizedLocalSourceRequest = z.infer<
  typeof artifactPreviewRegisterAuthorizedLocalSourceRequestSchema
>

export const artifactPreviewSourceRequestSchema = requestBaseSchema
  .extend({ sourceId: sourceIdSchema })
  .strict()
export type ArtifactPreviewSourceRequest = z.infer<typeof artifactPreviewSourceRequestSchema>

const artifactAttachmentUrlSchema = z
  .string()
  .regex(/^(?:daswork|dascowork)-artifact:\/\/[A-Za-z0-9_-]{16,256}\/[A-Za-z0-9_-]{16,256}$/u)

/**
 * This is an opaque, main-process-resolved URL. It is intentionally not a
 * `file:` URL, so the renderer never receives the source's absolute path.
 */
export const artifactPreviewComposerAttachmentSchema = z
  .object({
    sourceId: sourceIdSchema,
    label: z.string().min(1).max(1024),
    url: artifactAttachmentUrlSchema
  })
  .strict()
export type ArtifactPreviewComposerAttachment = z.infer<
  typeof artifactPreviewComposerAttachmentSchema
>

export const artifactPreviewFileIdentitySchema = z
  .object({
    dev: z.number().int().nonnegative(),
    ino: z.number().int().nonnegative(),
    size: z.number().int().nonnegative(),
    mtimeMs: z.number().nonnegative()
  })
  .strict()
export type ArtifactPreviewFileIdentity = z.infer<typeof artifactPreviewFileIdentitySchema>

export const artifactPreviewMetadataSchema = z
  .object({
    name: z.string().min(1).max(1024),
    size: z.number().int().nonnegative(),
    mtimeMs: z.number().nonnegative(),
    generation: z.number().int().nonnegative()
  })
  .strict()
export type ArtifactPreviewMetadata = z.infer<typeof artifactPreviewMetadataSchema>

export const artifactPreviewUnavailableReasonSchema = z.enum([
  'not-found',
  'identity-changed',
  'workspace-unavailable',
  'not-file',
  'expired'
])
export type ArtifactPreviewUnavailableReason = z.infer<
  typeof artifactPreviewUnavailableReasonSchema
>

const artifactPreviewSuccessSchema = z
  .object({ version: z.literal(ARTIFACT_PREVIEW_API_VERSION), sourceId: sourceIdSchema })
  .strict()

export const artifactPreviewComposerAttachmentResultSchema = artifactPreviewSuccessSchema
  .extend({ attachment: artifactPreviewComposerAttachmentSchema })
  .strict()
export type ArtifactPreviewComposerAttachmentResult = z.infer<
  typeof artifactPreviewComposerAttachmentResultSchema
>

export const artifactPreviewRegisterSourceResultSchema = artifactPreviewSuccessSchema
  .extend({ metadata: artifactPreviewMetadataSchema })
  .strict()
export type ArtifactPreviewRegisterSourceResult = z.infer<
  typeof artifactPreviewRegisterSourceResultSchema
>

const artifactPreviewUnavailableResultSchema = artifactPreviewSuccessSchema
  .extend({ unavailable: artifactPreviewUnavailableReasonSchema })
  .strict()

export const artifactPreviewMetadataResultSchema = z.union([
  artifactPreviewRegisterSourceResultSchema,
  artifactPreviewUnavailableResultSchema
])
export type ArtifactPreviewMetadataResult = z.infer<typeof artifactPreviewMetadataResultSchema>

const artifactPreviewTooLargeResultSchema = artifactPreviewRegisterSourceResultSchema
  .extend({
    content: z
      .object({
        kind: z.literal('too-large'),
        size: z.number().int().nonnegative(),
        limit: z.literal(ARTIFACT_PREVIEW_MAX_BYTES),
        generation: z.number().int().nonnegative()
      })
      .strict()
  })
  .strict()

export const artifactPreviewReadBinaryResultSchema = z.union([
  artifactPreviewRegisterSourceResultSchema
    .extend({
      content: z
        .object({
          kind: z.literal('binary'),
          encoding: z.literal('base64'),
          base64: z.string(),
          checksum: z.string().regex(/^[a-f0-9]{64}$/u),
          generation: z.number().int().nonnegative()
        })
        .strict()
    })
    .strict(),
  artifactPreviewTooLargeResultSchema,
  artifactPreviewUnavailableResultSchema
])
export type ArtifactPreviewReadBinaryResult = z.infer<typeof artifactPreviewReadBinaryResultSchema>

export const artifactOfficePdfResultSchema = z.union([
  artifactPreviewRegisterSourceResultSchema
    .extend({
      content: z.discriminatedUnion('kind', [
        z.strictObject({ kind: z.literal('docx-pdf'), base64: z.string().min(1) }),
        z.strictObject({
          kind: z.literal('pptx-pdf'),
          base64: z.string().min(1),
          presentationBase64: z.string().min(1)
        })
      ])
    })
    .strict(),
  artifactPreviewTooLargeResultSchema,
  artifactPreviewUnavailableResultSchema
])
export type ArtifactOfficePdfResult = z.infer<typeof artifactOfficePdfResultSchema>

export const artifactPreviewSourceChangeEventSchema = z
  .object({ version: z.literal(ARTIFACT_PREVIEW_API_VERSION), sourceId: sourceIdSchema })
  .strict()
export type ArtifactPreviewSourceChangeEvent = z.infer<
  typeof artifactPreviewSourceChangeEventSchema
>

export function isArtifactPreviewUnavailableResult(
  result: ArtifactPreviewMetadataResult | ArtifactPreviewReadBinaryResult | ArtifactOfficePdfResult
): result is {
  version: typeof ARTIFACT_PREVIEW_API_VERSION
  sourceId: string
  unavailable: ArtifactPreviewUnavailableReason
} {
  return 'unavailable' in result
}
