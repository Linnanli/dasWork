import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { appDataEncryptionName, migrateAppData } from './appDataMigration'

const roots: string[] = []
afterEach(() => roots.splice(0).forEach((path) => rmSync(path, { recursive: true, force: true })))

function fixture(): { source: string; target: string } {
  const root = mkdtempSync(join(tmpdir(), 'daswork-migration-'))
  roots.push(root)
  const source = join(root, 'dasCowork')
  mkdirSync(join(source, 'primary-runtime', 'versions', 'v1'), { recursive: true })
  writeFileSync(join(source, 'local-models.json'), '{"encryptedApiKey":"ciphertext"}')
  writeFileSync(
    join(source, 'primary-runtime', 'versions', 'v1', 'runtime.bin'),
    Buffer.from([0, 1, 255])
  )
  writeFileSync(join(source, 'SingletonLock'), 'stale-lock')
  return { source, target: join(root, 'DasWork') }
}

describe('DasWork application data migration', () => {
  it('copies private settings and Runtime bytes once and preserves the original data', () => {
    const { source, target } = fixture()
    const onError = vi.fn()
    expect(migrateAppData({ target, legacyPaths: [source], onError })).toBe(target)
    expect(readFileSync(join(target, 'local-models.json'), 'utf8')).toBe(
      readFileSync(join(source, 'local-models.json'), 'utf8')
    )
    expect(readFileSync(join(target, 'primary-runtime', 'versions', 'v1', 'runtime.bin'))).toEqual(
      Buffer.from([0, 1, 255])
    )
    expect(existsSync(join(source, 'SingletonLock'))).toBe(true)
    expect(existsSync(join(target, 'SingletonLock'))).toBe(false)
    expect(appDataEncryptionName(target)).toBe('desktop-app')
    writeFileSync(join(target, 'local-models.json'), 'new-settings')
    migrateAppData({ target, legacyPaths: [source], onError })
    expect(readFileSync(join(target, 'local-models.json'), 'utf8')).toBe('new-settings')
    expect(onError).not.toHaveBeenCalled()
  })

  it('migrates into an empty directory created by Electron', () => {
    const { source, target } = fixture()
    mkdirSync(target)
    expect(migrateAppData({ target, legacyPaths: [source], onError: vi.fn() })).toBe(target)
    expect(existsSync(join(target, 'local-models.json'))).toBe(true)
  })

  it('does not adopt a symlink as a legacy application directory', () => {
    const { source, target } = fixture()
    const linked = `${source}-link`
    symlinkSync(source, linked, 'dir')
    expect(migrateAppData({ target, legacyPaths: [linked], onError: vi.fn() })).toBe(target)
    expect(existsSync(target)).toBe(true)
    expect(existsSync(join(target, 'local-models.json'))).toBe(false)
    expect(appDataEncryptionName(target)).toBeUndefined()
  })

  it('creates a fresh profile and skips empty legacy directories', () => {
    const { source, target } = fixture()
    const empty = `${source}-empty`
    mkdirSync(empty)
    expect(migrateAppData({ target, legacyPaths: [empty, source], onError: vi.fn() })).toBe(target)
    expect(existsSync(join(target, 'local-models.json'))).toBe(true)
    const fresh = `${target}-fresh`
    expect(migrateAppData({ target: fresh, legacyPaths: [], onError: vi.fn() })).toBe(fresh)
    expect(existsSync(fresh)).toBe(true)
    expect(appDataEncryptionName(fresh)).toBeUndefined()
  })

  it('falls back to the untouched old profile when copying fails', () => {
    const { source, target } = fixture()
    writeFileSync(target, 'blocks the target parent')
    const onError = vi.fn()
    expect(
      migrateAppData({ target: join(target, 'DasWork'), legacyPaths: [source], onError })
    ).toBe(source)
    expect(onError).toHaveBeenCalledOnce()
    expect(readFileSync(join(source, 'local-models.json'), 'utf8')).toContain('ciphertext')
  })
})
