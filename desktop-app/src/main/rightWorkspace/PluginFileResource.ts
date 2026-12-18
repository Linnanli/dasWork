import { createHash, randomUUID } from 'node:crypto'
import { constants, watch, type FSWatcher } from 'node:fs'
import { access, open, rename, unlink } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import type { MessageBoxOptions } from 'electron'
import { z } from 'zod'
import { ARTIFACT_PREVIEW_MAX_BYTES } from '../../shared/artifactPreviewApi'
import { pluginFileExtension } from '../../shared/fileWorkspaceApi'
import { mediaTypeForPath } from '../localMediaProtocol'
import {
  decodeUtf8,
  resolveWorkspaceFile,
  type FileWorkspaceArtifactFile,
  type FileWorkspaceResolvedRoot
} from './FileWorkspaceService'

export type PluginFileRequest = {
  owner: number
  threadId: string
  relativePath: string
  entry: {
    id: string
    title: string
    extensions?: readonly string[]
    pluginId?: string
    server?: string
    httpOrigin?: string | null
  }
  signal: AbortSignal
  allowWrite?: boolean
}

type FileHost = {
  root: FileWorkspaceResolvedRoot
  active(): boolean
  ask(options: MessageBoxOptions): Promise<{ response: number }>
}
type FileRead = {
  uri: string
  extension: string
  mimeType: string
  _meta: { 'openai/resource': { etag: string; writable?: true } }
} & ({ text: string } | { blob: string })
type FileSave =
  | { outcome: 'saved' | 'conflict'; etag: string }
  | { outcome: 'too-large'; maxBytes: number }
type Identity = FileWorkspaceArtifactFile['identity']

const readOptions = z.object({
  'openai/resource': z.object({ representation: z.enum(['blob', 'text']).optional() }).optional()
})
const writeOptions = z
  .object({
    uri: z.string(),
    ifMatch: z.string().min(1).optional(),
    text: z.string().optional(),
    blob: z.string().optional()
  })
  .refine(({ text, blob }) => (text === undefined) !== (blob === undefined))

const saves = new Map<string, Promise<FileSave>>()

function etag(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function sameFile(a: Identity, b: Identity): boolean {
  return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeMs === b.mtimeMs
}

async function canEdit(path: string): Promise<boolean> {
  try {
    await access(path, constants.W_OK)
    await access(dirname(path), constants.W_OK)
    return true
  } catch {
    return false
  }
}

function label(value: string): string {
  return value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').trim()
}

/** A single consented file. Neither MCP resource parameters nor iframe messages choose a path. */
export class PluginFileResource {
  readonly uri = 'codex-resource://' + randomUUID()
  readonly input: { file: { name: string; resourceUri: string } }
  readonly meta: { 'openai/resource': { path: string } }
  private closed = false
  private lastRead?: string
  private readonly listeners = new Set<() => void>()
  private watcher?: FSWatcher

  private constructor(
    private readonly host: FileHost,
    private readonly source: FileWorkspaceArtifactFile,
    private readonly extension: string,
    readonly writable: boolean
  ) {
    this.input = { file: { name: basename(source.absolutePath), resourceUri: this.uri } }
    this.meta = { 'openai/resource': { path: source.absolutePath } }
  }

  static async open(input: PluginFileRequest, host: FileHost): Promise<PluginFileResource> {
    const { entry, relativePath, signal } = input
    const extension = pluginFileExtension(relativePath, entry.extensions)
    if (!extension || !host.active()) throw Error('PLUGIN_FILE_UNAVAILABLE')
    const file = await resolveWorkspaceFile(host.root, relativePath)
    if (file.relativePath !== relativePath) throw Error('PLUGIN_FILE_UNAVAILABLE')
    if (file.identity.size > ARTIFACT_PREVIEW_MAX_BYTES) throw Error('PLUGIN_FILE_TOO_LARGE')
    const editable = input.allowWrite === true && (await canEdit(file.absolutePath))
    const service = label(entry.server ?? entry.pluginId ?? entry.title)
    const origin = entry.httpOrigin ? '远程服务 ' + label(entry.httpOrigin) : '本地服务'
    signal.throwIfAborted()
    const { response } = await host.ask({
      type: 'question',
      message: '允许“' + label(entry.title) + '”打开这个文件？',
      detail: [
        label(file.absolutePath),
        origin + '（' + service + '）将收到文件的完整路径，插件可以读取文件内容。',
        editable ? '选择允许编辑后，插件还可以保存对此文件的更改。' : ''
      ]
        .filter(Boolean)
        .join('\n\n'),
      buttons: ['使用内置查看器', '仅查看', ...(editable ? ['允许编辑'] : [])],
      defaultId: 1,
      cancelId: 0,
      noLink: true,
      signal
    })
    signal.throwIfAborted()
    const writable = editable && response === 2
    if (!writable && response !== 1) throw Error('PLUGIN_FILE_DECLINED')
    const grant = new PluginFileResource(host, file, extension, writable)
    const current = await grant.resolve(signal)
    if (!sameFile(current.identity, file.identity)) throw Error('PLUGIN_FILE_CHANGED')
    return grant
  }

  matches(uri: string): boolean {
    // Codex viewers may append a display name. It never participates in path resolution.
    return uri === this.uri || uri.startsWith(this.uri + '/')
  }

  async read(uri: string, meta?: unknown, signal?: AbortSignal): Promise<{ contents: FileRead[] }> {
    this.requireUri(uri)
    const options = readOptions.safeParse(meta ?? {})
    if (!options.success) throw Error('PLUGIN_INVALID_ARGUMENTS')
    const representation = options.data['openai/resource']?.representation
    const snapshot = await this.snapshot(signal)
    const text = representation === 'blob' ? null : decodeUtf8(snapshot.bytes)
    if (representation === 'text' && text === null) throw Error('PLUGIN_FILE_NOT_TEXT')
    this.lastRead = snapshot.etag
    return {
      contents: [
        {
          uri,
          extension: this.extension,
          mimeType:
            mediaTypeForPath(this.source.absolutePath) ??
            (text === null ? 'application/octet-stream' : 'text/plain'),
          _meta: {
            'openai/resource': { etag: snapshot.etag, ...(this.writable ? { writable: true } : {}) }
          },
          ...(text === null ? { blob: snapshot.bytes.toString('base64') } : { text })
        }
      ]
    }
  }

  async write(params: unknown, signal?: AbortSignal): Promise<FileSave> {
    if (!this.writable) throw Error('PLUGIN_FILE_READ_ONLY')
    const parsed = writeOptions.safeParse(params)
    if (!parsed.success) throw Error('PLUGIN_INVALID_ARGUMENTS')
    const { uri, ifMatch, text, blob } = parsed.data
    this.requireUri(uri)
    const length = blob === undefined ? Buffer.byteLength(text!) : Buffer.byteLength(blob, 'base64')
    if (length > ARTIFACT_PREVIEW_MAX_BYTES)
      return { outcome: 'too-large', maxBytes: ARTIFACT_PREVIEW_MAX_BYTES }
    if (blob !== undefined && !z.base64().safeParse(blob).success)
      throw Error('PLUGIN_INVALID_ARGUMENTS')
    const bytes = blob === undefined ? Buffer.from(text!) : Buffer.from(blob, 'base64')

    // Two plugin tabs can edit one path. Compare against the version seen before queueing.
    const expected = ifMatch ?? this.lastRead
    const path = this.source.absolutePath
    const save = (): Promise<FileSave> => this.save(bytes, expected, signal)
    const operation = saves.get(path)?.then(save, save) ?? save()
    saves.set(path, operation)
    try {
      return await operation
    } finally {
      if (saves.get(path) === operation) saves.delete(path)
    }
  }

  subscribe(uri: string, notify: () => void): () => void {
    this.requireUri(uri)
    if (uri !== this.uri) throw Error('PLUGIN_RESOURCE_UNAVAILABLE')
    if (!this.watcher) {
      // Watch the containing directory so atomic replacements do not orphan the subscription.
      const path = this.source.absolutePath
      const changed = (): void => {
        if (!this.closed && this.host.active()) for (const listener of this.listeners) listener()
      }
      this.watcher = watch(dirname(path), { persistent: false }, (_event, name) => {
        if (name === null || name === basename(path)) changed()
      })
      this.watcher.on('error', () => {
        this.stopWatching()
        changed()
      })
    }
    this.listeners.add(notify)
    return () => {
      this.listeners.delete(notify)
      if (!this.listeners.size) this.stopWatching()
    }
  }

  close(): void {
    this.closed = true
    this.listeners.clear()
    this.stopWatching()
  }

  private stopWatching(): void {
    this.watcher?.close()
    this.watcher = undefined
  }

  private requireUri(uri: string): void {
    if (this.closed || !this.host.active()) throw Error('PLUGIN_INACTIVE')
    if (!this.matches(uri)) throw Error('PLUGIN_RESOURCE_UNAVAILABLE')
  }

  private async resolve(signal?: AbortSignal): Promise<FileWorkspaceArtifactFile> {
    signal?.throwIfAborted()
    const current = await resolveWorkspaceFile(this.host.root, this.source.relativePath)
    signal?.throwIfAborted()
    if (this.closed || !this.host.active()) throw Error('PLUGIN_INACTIVE')
    if (current.absolutePath !== this.source.absolutePath) throw Error('PLUGIN_FILE_CHANGED')
    if (current.identity.size > ARTIFACT_PREVIEW_MAX_BYTES) throw Error('PLUGIN_FILE_TOO_LARGE')
    return current
  }

  private async snapshot(signal?: AbortSignal): Promise<{
    bytes: Buffer
    etag: string
    identity: Identity
    mode: number
  }> {
    const { absolutePath, identity } = await this.resolve(signal)
    const handle = await open(absolutePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
    try {
      const info = await handle.stat()
      if (!sameFile(info, identity)) throw Error('PLUGIN_FILE_CHANGED')
      const bytes = await handle.readFile({ signal })
      if (!sameFile(await handle.stat(), info)) throw Error('PLUGIN_FILE_CHANGED')
      if (this.closed || !this.host.active()) throw Error('PLUGIN_INACTIVE')
      return { bytes, etag: etag(bytes), identity, mode: info.mode }
    } finally {
      await handle.close()
    }
  }

  private async save(bytes: Buffer, expected?: string, signal?: AbortSignal): Promise<FileSave> {
    const before = await this.snapshot(signal)
    if (expected !== before.etag) return { outcome: 'conflict', etag: before.etag }
    const path = this.source.absolutePath
    if (!(await canEdit(path))) throw Error('PLUGIN_FILE_READ_ONLY')
    const temp = join(dirname(path), '.daswork-' + randomUUID() + '.tmp')
    const output = await open(temp, 'wx', 0o600)
    let committed = false
    try {
      try {
        await output.writeFile(bytes, { signal })
        await output.chmod(before.mode & 0o777)
      } finally {
        await output.close()
      }
      const latest = await this.resolve(signal)
      if (!sameFile(latest.identity, before.identity)) {
        return { outcome: 'conflict', etag: (await this.snapshot(signal)).etag }
      }
      await rename(temp, path)
      committed = true
      this.lastRead = etag(bytes)
      return { outcome: 'saved', etag: this.lastRead }
    } finally {
      if (!committed) await unlink(temp)
    }
  }
}
