import { createHash, createPublicKey, verify, type KeyObject } from 'node:crypto'

import { z } from 'zod'

import { PrimaryRuntimeHttpClient } from './PrimaryRuntimeHttpClient'
import type {
  PrimaryRuntimeArch,
  PrimaryRuntimePlatform,
  PrimaryRuntimeReleaseBudget,
  PrimaryRuntimeReleaseDescriptor
} from './primaryRuntimeTypes'

const MAX_MANIFEST_BYTES = 1024 * 1024

const releaseBudgetSchema = z
  .object({
    maxArchiveBytes: z.number().int().positive(),
    maxUnpackedBytes: z.number().int().positive(),
    minimumFreeDiskBytes: z.number().int().positive(),
    maxColdInstallMs: z.number().int().positive(),
    maxMainEventLoopDelayP99Ms: z.number().int().positive(),
    maxMainEventLoopDelayMaxMs: z.number().int().positive()
  })
  .strict()

const manifestReleaseSchema = z
  .object({
    platform: z.string().min(1),
    arch: z.string().min(1),
    version: z.string().min(1),
    archiveFormat: z.literal('zip'),
    archiveUrl: z.string().url(),
    archiveSizeBytes: z.number().int().positive(),
    archiveSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    budget: releaseBudgetSchema
  })
  .strict()

const manifestSchema = z
  .object({
    schemaVersion: z.literal(1),
    sequence: z.number().int().positive(),
    channel: z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/u),
    issuedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    keyId: z.string().min(1),
    releases: z.array(manifestReleaseSchema).min(1),
    signature: z.string().min(1)
  })
  .strict()

export type PrimaryRuntimeSignedReleaseManifest = z.infer<typeof manifestSchema>
export type PrimaryRuntimeManifestPublicKey = string | KeyObject

export type PrimaryRuntimeVerifiedRelease = PrimaryRuntimeReleaseDescriptor & {
  archiveUrl: string
  allowedOrigins: readonly string[]
  sequence: number
  issuedAt: string
  expiresAt: string
  payloadHash: string
  keyId: string
  keySha256: string
  channel: string
}

export function parseAndVerifyPrimaryRuntimeReleaseManifest(input: {
  manifest: unknown
  publicKeys: Readonly<Record<string, PrimaryRuntimeManifestPublicKey>>
  allowedOrigins: readonly string[]
  channel: string
  platform: PrimaryRuntimePlatform
  arch: PrimaryRuntimeArch
  now: Date
  highestAcceptedSequence?: number
}): PrimaryRuntimeVerifiedRelease {
  const manifest = manifestSchema.parse(input.manifest)
  if (manifest.channel !== input.channel) {
    throw new Error('Primary Runtime manifest channel does not match the configured channel.')
  }

  const issuedAt = Date.parse(manifest.issuedAt)
  const expiresAt = Date.parse(manifest.expiresAt)
  if (!Number.isFinite(issuedAt) || !Number.isFinite(expiresAt) || expiresAt <= issuedAt) {
    throw new Error('Primary Runtime manifest has an invalid validity window.')
  }
  const now = input.now.getTime()
  if (issuedAt > now) throw new Error('Primary Runtime manifest is not valid yet.')
  if (expiresAt <= now) throw new Error('Primary Runtime manifest has expired.')
  if (
    input.highestAcceptedSequence !== undefined &&
    manifest.sequence < input.highestAcceptedSequence
  ) {
    throw new Error('Primary Runtime manifest sequence has rolled back.')
  }

  const key = Object.hasOwn(input.publicKeys, manifest.keyId) ? input.publicKeys[manifest.keyId] : undefined
  if (!key) throw new Error(`Primary Runtime manifest uses unknown key ID: ${manifest.keyId}.`)
  const publicKey = publicKeyFor(key)
  const signature = decodeBase64Signature(manifest.signature)
  const unsigned = Object.fromEntries(
    Object.entries(manifest).filter(([key]) => key !== 'signature')
  )
  const canonical = canonicalPrimaryRuntimeReleaseManifestPayload(unsigned)
  if (
    !verify(
      null,
      Buffer.from(canonical, 'utf8'),
      publicKey,
      signature
    )
  ) {
    throw new Error('Primary Runtime manifest signature is invalid.')
  }

  const releases = manifest.releases.filter(
    (release) => release.platform === input.platform && release.arch === input.arch
  )
  if (releases.length !== 1) {
    throw new Error(
      'Primary Runtime manifest has no unique release for this platform and architecture.'
    )
  }
  const release = releases[0]
  const archiveUrl = validateArchiveUrl(release.archiveUrl, input.allowedOrigins)
  if (release.archiveSizeBytes > release.budget.maxArchiveBytes) {
    throw new Error('Primary Runtime manifest archive exceeds its declared maximum size.')
  }
  return {
    version: release.version,
    archiveFormat: release.archiveFormat,
    archiveSizeBytes: release.archiveSizeBytes,
    archiveSha256: release.archiveSha256,
    budget: release.budget satisfies PrimaryRuntimeReleaseBudget,
    archiveUrl: archiveUrl.toString(),
    allowedOrigins: normalizedAllowedOrigins(input.allowedOrigins),
    sequence: manifest.sequence,
    issuedAt: manifest.issuedAt,
    expiresAt: manifest.expiresAt,
    payloadHash: createHash('sha256').update(canonical).digest('hex'),
    keyId: manifest.keyId,
    keySha256: createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex'),
    channel: manifest.channel
  }
}

export function canonicalPrimaryRuntimeReleaseManifestPayload(
  value: Record<string, unknown>
): string {
  return canonicalJson(value)
}

export async function fetchPrimaryRuntimeReleaseManifest(input: {
  manifestUrl: string
  allowedOrigins: readonly string[]
  fetchImpl?: typeof fetch
  signal?: AbortSignal
}): Promise<unknown> {
  return new PrimaryRuntimeHttpClient({
    allowedOrigins: input.allowedOrigins,
    fetchImpl: input.fetchImpl
  }).getJson(input.manifestUrl, { maxBytes: MAX_MANIFEST_BYTES, signal: input.signal })
}

function validateArchiveUrl(value: string, allowedOrigins: readonly string[]): URL {
  const archiveUrl = new URL(value)
  if (
    archiveUrl.protocol !== 'https:' ||
    archiveUrl.username ||
    archiveUrl.password ||
    archiveUrl.hash
  ) {
    throw new Error(
      'Primary Runtime manifest URL must use HTTPS without credentials or a fragment.'
    )
  }
  if (!normalizedAllowedOrigins(allowedOrigins).includes(archiveUrl.origin)) {
    throw new Error('Primary Runtime manifest URL origin is not in the trusted allowlist.')
  }
  return archiveUrl
}

function normalizedAllowedOrigins(origins: readonly string[]): string[] {
  if (origins.length === 0) {
    throw new Error('Primary Runtime manifest trusted origin allowlist must not be empty.')
  }
  return [...new Set(origins.map(normalizedAllowedOrigin))]
}

function normalizedAllowedOrigin(origin: string): string {
  const url = new URL(origin)
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('Primary Runtime manifest trusted origins must be exact HTTPS origins.')
  }
  return url.origin
}

function decodeBase64Signature(value: string): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/u.test(value)) {
    throw new Error('Primary Runtime manifest signature is not base64.')
  }
  const signature = Buffer.from(value, 'base64')
  if (signature.byteLength === 0) throw new Error('Primary Runtime manifest signature is empty.')
  return signature
}

function publicKeyFor(key: PrimaryRuntimeManifestPublicKey): KeyObject {
  if (typeof key === 'string') return createPublicKey(key)
  if (key.type !== 'public') {
    throw new Error('Primary Runtime manifest keyring must contain public keys.')
  }
  return key
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value)
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value))
      throw new Error('Primary Runtime manifest has a non-finite number.')
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error('Primary Runtime manifest has an unsupported value.')
  }

  const record = value as Record<string, unknown>
  return `{${Object.keys(record)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
    .join(',')}}`
}
