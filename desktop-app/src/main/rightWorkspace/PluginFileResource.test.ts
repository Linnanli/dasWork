import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rename,
  rm,
  symlink,
  truncate,
  writeFile
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { MessageBoxOptions } from 'electron'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ARTIFACT_PREVIEW_MAX_BYTES } from '../../shared/artifactPreviewApi'
import { PluginFileResource, type PluginFileRequest } from './PluginFileResource'

describe('PluginFileResource', () => {
  let directory: string
  let root: string
  let path: string
  let request: PluginFileRequest
  const resources: PluginFileResource[] = []
  const active = vi.fn(() => true)
  const ask = vi.fn<(options: MessageBoxOptions) => Promise<{ response: number }>>(async () => ({
    response: 2
  }))

  async function authorize(overrides?: Partial<PluginFileRequest>): Promise<PluginFileResource> {
    const file = await PluginFileResource.open(
      { ...request, ...overrides },
      {
        root: { rootId: 'thread', path: root },
        active,
        ask
      }
    )
    resources.push(file)
    return file
  }

  beforeEach(async () => {
    request = {
      owner: 8,
      threadId: 'thread',
      relativePath: 'report.TAR.GZ',
      entry: {
        id: 'editor',
        title: 'Editor',
        server: 'Documents',
        httpOrigin: 'https://example.com',
        extensions: ['gz', '.tar.gz']
      },
      signal: new AbortController().signal,
      allowWrite: true
    }
    active.mockReset()
    ask.mockReset()
    directory = await realpath(await mkdtemp(join(tmpdir(), 'dw-plugin-file-')))
    root = join(directory, 'project')
    await mkdir(root)
    path = join(root, request.relativePath)
    await writeFile(path, 'original')
  })

  afterEach(async () => {
    for (const file of resources.splice(0)) file.close()
    await rm(directory, { recursive: true, force: true })
  })

  it('shows the actual service and canonical path before sharing any file metadata', async () => {
    ask.mockResolvedValueOnce({ response: 0 })
    await expect(authorize()).rejects.toThrow('PLUGIN_FILE_DECLINED')
    const dialog = ask.mock.calls[0][0]
    expect(dialog).toMatchObject({
      buttons: ['使用内置查看器', '仅查看', '允许编辑'],
      defaultId: 1,
      cancelId: 0
    })
    expect(dialog.detail).toContain(path)
    expect(dialog.detail).toContain('远程服务 https://example.com（Documents）')
    const file = await authorize()
    expect(file.input).toEqual({ file: { name: request.relativePath, resourceUri: file.uri } })
    expect(file.meta).toEqual({ 'openai/resource': { path } })
    expect(file.uri).toMatch(/^codex-resource:\/\//)
    expect(await file.read(file.uri)).toEqual({
      contents: [
        {
          text: 'original',
          uri: file.uri,
          mimeType: 'text/plain',
          extension: 'tar.gz',
          _meta: { 'openai/resource': { etag: expect.any(String), writable: true } }
        }
      ]
    })
  })

  it('never prompts for a path outside the project, unmatched, inactive, or oversized files', async () => {
    await writeFile(join(directory, 'other.gz'), 'unrelated')
    await symlink(join(directory, 'other.gz'), join(root, 'linked.gz'))
    await expect(authorize({ relativePath: '../other.gz' })).rejects.toThrow()
    await expect(authorize({ relativePath: 'linked.gz' })).rejects.toThrow()
    await expect(authorize({ relativePath: 'x.png' })).rejects.toThrow('PLUGIN_FILE_UNAVAILABLE')
    active.mockReturnValueOnce(false)
    await expect(authorize()).rejects.toThrow('PLUGIN_FILE_UNAVAILABLE')
    await truncate(path, ARTIFACT_PREVIEW_MAX_BYTES + 1)
    await expect(authorize()).rejects.toThrow('PLUGIN_FILE_TOO_LARGE')
    expect(ask).not.toHaveBeenCalled()
  })

  it('rejects replacements while prompting and redirects after consent', async () => {
    ask.mockImplementationOnce(async () => {
      await writeFile(path, 'changed during confirmation')
      return { response: 1 }
    })
    await expect(authorize()).rejects.toThrow('PLUGIN_FILE_CHANGED')
    const file = await authorize()
    await rename(path, join(root, 'other.gz'))
    await symlink(join(root, 'other.gz'), path)
    await expect(file.read(file.uri)).rejects.toThrow('PLUGIN_FILE_CHANGED')
    await expect(file.write({ uri: file.uri, text: 'x' })).rejects.toThrow('PLUGIN_FILE_CHANGED')
  })

  it('binds read and write to a single authorized file and to the current permission', async () => {
    ask.mockResolvedValueOnce({ response: 1 })
    const file = await authorize({ allowWrite: false })
    expect(ask.mock.calls[0][0].buttons).toEqual(['使用内置查看器', '仅查看'])
    const { contents } = await file.read(file.uri)
    expect(contents[0]._meta['openai/resource']).not.toHaveProperty('writable')
    await expect(file.write({ uri: file.uri, text: 'x' })).rejects.toThrow('PLUGIN_FILE_READ_ONLY')
    const other = await authorize()
    await expect(other.read(file.uri)).rejects.toThrow('PLUGIN_RESOURCE_UNAVAILABLE')
    await expect(other.write({ uri: file.uri, text: 'x' })).rejects.toThrow(
      'PLUGIN_RESOURCE_UNAVAILABLE'
    )
    expect(() => other.subscribe(file.uri, vi.fn())).toThrow('PLUGIN_RESOURCE_UNAVAILABLE')
    active.mockReturnValue(false)
    await expect(file.read(file.uri)).rejects.toThrow('PLUGIN_INACTIVE')
    await expect(other.write({ uri: other.uri, text: 'x' })).rejects.toThrow('PLUGIN_INACTIVE')
    expect(await readFile(path, 'utf8')).toBe('original')
  })

  it('supports text and binary representations and rejects malformed writes', async () => {
    const file = await authorize()
    const uri = file.uri + '/name.gz'
    expect(() => file.subscribe(uri, vi.fn())).toThrow('PLUGIN_RESOURCE_UNAVAILABLE')
    await expect(file.read(uri, { 'openai/resource': { representation: 'raw' } })).rejects.toThrow(
      'PLUGIN_INVALID_ARGUMENTS'
    )
    const blob = Buffer.from([0, 1, 255]).toString('base64')
    expect(await file.read(uri, { 'openai/resource': { representation: 'blob' } })).toMatchObject({
      contents: [{ blob: Buffer.from('original').toString('base64') }]
    })
    for (const params of [{}, { blob, text: 'x' }, { blob: 'invalid' }]) {
      await expect(file.write({ uri, ...params })).rejects.toThrow('PLUGIN_INVALID_ARGUMENTS')
    }
    expect(await file.write({ uri, blob })).toMatchObject({ outcome: 'saved' })
    expect(await file.read(uri)).toMatchObject({ contents: [{ blob }] })
    await expect(file.read(uri, { 'openai/resource': { representation: 'text' } })).rejects.toThrow(
      'PLUGIN_FILE_NOT_TEXT'
    )
    await expect(file.write({ uri, text: 'cancelled' }, AbortSignal.abort())).rejects.toThrow()
    expect(await readFile(path, 'base64')).toBe(blob)
  })

  it('requires the observed version and serializes competing saves for one path', async () => {
    const first = await authorize()
    const second = await authorize()
    expect(await first.write({ uri: first.uri, text: 'unobserved' })).toMatchObject({
      outcome: 'conflict'
    })
    const { contents } = await first.read(first.uri)
    const ifMatch = contents[0]._meta['openai/resource'].etag
    await second.read(second.uri)
    const [saved, conflict] = await Promise.all([
      first.write({ uri: first.uri, text: 'first', ifMatch }),
      second.write({ uri: second.uri, text: 'second' })
    ])
    if (saved.outcome !== 'saved') throw Error('Expected the first save to win')
    expect(conflict).toEqual({ outcome: 'conflict', etag: saved.etag })
    expect(await readFile(path, 'utf8')).toBe('first')
  })

  it('reports external replacements, protects newer data and revokes subscriptions', async () => {
    const file = await authorize()
    const notify = vi.fn()
    const stop = file.subscribe(file.uri, notify)
    await file.read(file.uri)
    const external = join(root, 'external')
    await writeFile(external, 'new')
    await rename(external, path)
    await vi.waitFor(() => expect(notify).toHaveBeenCalled())
    expect(await file.write({ uri: file.uri, text: 'stale' })).toMatchObject({
      outcome: 'conflict'
    })
    expect(await readFile(path, 'utf8')).toBe('new')
    stop()
    const removed = vi.fn()
    file.subscribe(file.uri, removed)()
    const next = vi.fn()
    file.subscribe(file.uri, next)
    await writeFile(path, 'another change')
    await vi.waitFor(() => expect(next).toHaveBeenCalled())
    expect(removed).not.toHaveBeenCalled()
    file.close()
    await expect(file.read(file.uri)).rejects.toThrow('PLUGIN_INACTIVE')
  })
})
