import { mkdtemp, readFile, readdir, rm, symlink, unlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OwnerJournalFiles } from './OwnerJournalFiles'

// Unit codec only; OS encryption remains the responsibility of SecretStorage.
const secrets = {
  isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value),
  decryptString: (value: Buffer) => value.toString()
}
let root: string
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'owner-journal-pages-'))
})
afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})
const files = (): OwnerJournalFiles => new OwnerJournalFiles(root, secrets, process.platform)
const decode = async (path: string): Promise<Record<string, unknown>> =>
  JSON.parse(
    Buffer.from(JSON.parse(await readFile(join(root, path), 'utf8')).encrypted, 'base64').toString()
  )

describe('private owner journal partitions', () => {
  it('reads the original legacy envelope without creating a partition', async () => {
    const original = { schemaVersion: 1, owners: [] }
    await writeFile(
      join(root, 'legacy.json'),
      JSON.stringify({
        schemaVersion: 1,
        encrypted: Buffer.from(JSON.stringify(original)).toString('base64')
      }),
      { mode: 0o600 }
    )
    expect(await files().read('legacy.json')).toEqual(original)
    expect(await readdir(root)).toEqual(['legacy.json'])
  })
  it('round trips more than 4 MiB without a lifetime size cap and removes only its own parts', async () => {
    const value = {
      originalId: 'original-operation',
      cumulativeCalls: '9001',
      unresolvedCalls: '9000',
      records: Array.from({ length: 9000 }, (_, index) => ({
        index,
        observation: 'x'.repeat(600) + '工具😀'
      }))
    }
    expect(Buffer.byteLength(JSON.stringify(value))).toBeGreaterThan(4 * 1024 * 1024)
    await files().write('active.json', value)
    const head = await decode('active.json')
    expect(head.profile).toBe('MAIN_OWNER_VALUE_PARTS_V2')
    expect(await files().read('active.json')).toEqual(value)
    await writeFile(join(root, 'unrelated.txt'), 'untouched')
    await files().remove('active.json')
    expect(await readdir(root)).toEqual(['unrelated.txt'])
  }, 30_000)
  it('preserves the previously published value when writing a new partition fails', async () => {
    const original = { originalId: 'same-operation', calls: '17' }
    await files().write('active.json', original)
    const encrypt = vi.spyOn(secrets, 'encryptString')
    encrypt
      .mockImplementationOnce((value) => Buffer.from(value))
      .mockImplementationOnce(() => {
        throw new Error('unit disk boundary')
      })
    await expect(files().write('active.json', { records: 'x'.repeat(800_000) })).rejects.toThrow(
      'unit disk boundary'
    )
    expect(await files().read('active.json')).toEqual(original)
  })
  it.each(['missing', 'foreign-index', 'symlink'] as const)(
    'rejects a %s part without reconstructing or changing the original head',
    async (fault) => {
      await files().write('active.json', { records: 'x'.repeat(300_000) })
      const head = await decode('active.json'),
        before = await readFile(join(root, 'active.json'), 'utf8')
      const part = `active.json.parts/${head.revision}/0.json`
      if (fault === 'missing') await unlink(join(root, part))
      if (fault === 'foreign-index') {
        const original = await decode(part)
        await writeFile(
          join(root, part),
          JSON.stringify({
            schemaVersion: 1,
            encrypted: Buffer.from(JSON.stringify({ ...original, index: 1 })).toString('base64')
          }),
          { mode: 0o600 }
        )
      }
      if (fault === 'symlink') {
        await unlink(join(root, part))
        await writeFile(join(root, 'foreign.json'), 'foreign')
        await symlink(join(root, 'foreign.json'), join(root, part))
      }
      await expect(files().read('active.json')).rejects.toThrow()
      expect(await readFile(join(root, 'active.json'), 'utf8')).toBe(before)
    }
  )
})
