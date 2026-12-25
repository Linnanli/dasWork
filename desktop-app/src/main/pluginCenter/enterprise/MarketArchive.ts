import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { crc32 } from 'node:zlib'
import * as yauzl from 'yauzl'
import { MarketError } from './MarketClient'

const MiB = 1024 * 1024
const invalid = (): MarketError => new MarketError('安装包内容无效，已停止安装。')

function open(bytes: Buffer): Promise<yauzl.ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(
      bytes,
      { lazyEntries: true, strictFileNames: true, validateEntrySizes: true },
      (error, archive) => {
        if (error || !archive) reject(invalid())
        else resolve(archive)
      }
    )
  })
}

function inspect(archive: yauzl.ZipFile): Promise<yauzl.Entry[]> {
  if (archive.entryCount > 1000) throw invalid()
  return new Promise((resolve, reject) => {
    const entries: yauzl.Entry[] = []
    const seen = new Set<string>()
    let total = 0
    archive.once('error', () => reject(invalid()))
    archive.once('end', () => resolve(entries))
    archive.on('entry', (entry: yauzl.Entry) => {
      const folder = entry.fileName.endsWith('/')
      const path = folder ? entry.fileName.slice(0, -1) : entry.fileName
      const parts = path.split('/')
      const key = path.normalize('NFC').toLowerCase()
      const mode = (entry.externalFileAttributes >>> 16) & 0o170000
      if (
        entries.length >= 1000 ||
        seen.has(key) ||
        entry.isEncrypted() ||
        (mode && mode !== (folder ? 0o040000 : 0o100000)) ||
        !Number.isSafeInteger(entry.uncompressedSize) ||
        entry.uncompressedSize < 0 ||
        (folder && entry.uncompressedSize !== 0) ||
        (total += entry.uncompressedSize) > 50 * MiB ||
        path.length > 1024 ||
        parts.length > 64 ||
        parts.some(
          (part) =>
            !part ||
            part.length > 255 ||
            /[\\:\p{Cc}*?"<>|]|[. ]$/u.test(part) ||
            /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part)
        )
      ) {
        reject(invalid())
        return
      }
      seen.add(key)
      if (!folder) entries.push(entry)
      archive.readEntry()
    })
    archive.readEntry()
  })
}

async function read(
  archive: yauzl.ZipFile,
  entry: yauzl.Entry,
  signal: AbortSignal
): Promise<Buffer> {
  const stream = await new Promise<NodeJS.ReadableStream>((resolve, reject) => {
    archive.openReadStream(entry, (error, source) => {
      if (error || !source) reject(invalid())
      else resolve(source)
    })
  })
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of stream) {
    signal.throwIfAborted()
    const bytes = Buffer.from(chunk)
    if ((size += bytes.length) > entry.uncompressedSize) throw invalid()
    chunks.push(bytes)
  }
  const result = Buffer.concat(chunks)
  if (size !== entry.uncompressedSize || crc32(result) !== entry.crc32) throw invalid()
  return result
}

// Only write into a fresh private staging directory. Reject archive links,
// ambiguous manifests and path aliases before handing anything to Codex.
export async function extractMarketArchive(
  bytes: Buffer,
  root: string,
  kind: 'PLUGIN' | 'SKILL',
  signal: AbortSignal
): Promise<void> {
  const archive = await open(bytes)
  try {
    const entries = await inspect(archive)
    const paths = entries.map((entry) => entry.fileName)
    const manifests = paths.filter((p) => p === 'plugin.json' || p === '.codex-plugin/plugin.json')
    let prefix = ''
    if (kind === 'SKILL') {
      const skills = paths.filter((p) => p === 'SKILL.md' || p.endsWith('/SKILL.md'))
      if (skills.length !== 1) throw invalid()
      prefix = skills[0].slice(0, -'SKILL.md'.length)
      if (
        paths.some(
          (p) =>
            !p.startsWith(prefix) ||
            ['plugin.json', '.codex-plugin/plugin.json', '.claude-plugin/plugin.json'].includes(
              p.slice(prefix.length)
            )
        )
      )
        throw invalid()
    } else if (manifests.length !== 1 || paths.includes('SKILL.md')) throw invalid()
    await mkdir(root, { mode: 0o700 })
    for (const entry of entries) {
      signal.throwIfAborted()
      const relative = entry.fileName.slice(prefix.length)
      const parts = (relative === 'plugin.json' ? '.codex-plugin/plugin.json' : relative).split('/')
      const file = parts.pop()!
      const directory = join(root, ...parts)
      const content = await read(archive, entry, signal)
      await mkdir(directory, { recursive: true, mode: 0o700 })
      const executable = (entry.externalFileAttributes >>> 16) & 0o111
      await writeFile(join(directory, file), content, {
        flag: 'wx',
        mode: executable ? 0o700 : 0o600
      })
    }
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof MarketError) throw error
    throw invalid()
  } finally {
    archive.close()
  }
}
