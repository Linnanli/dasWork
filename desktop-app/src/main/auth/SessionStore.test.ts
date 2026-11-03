import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from 'node:crypto'
import {
  mkdtemp,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
  chmod,
  mkdir,
  symlink
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionStore, type SecretStorage, type SessionDocument } from './SessionStore'

const roots: string[] = []
afterEach(async () => {
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
async function setup(): Promise<{
  root: string
  secrets: SecretStorage
  store: SessionStore
  document: SessionDocument
  file: string
}> {
  const root = await mkdtemp(join(tmpdir(), 'daswork-enterprise-store-'))
  roots.push(root)
  const key = randomBytes(32)
  // Unit-only AES adapter exercises filesystem persistence; it does not qualify actual Electron OS storage.
  const secrets: SecretStorage = {
    isEncryptionAvailable: () => true,
    encryptString: (value) => {
      const iv = randomBytes(12),
        cipher = createCipheriv('aes-256-gcm', key, iv)
      const body = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), body])
    },
    decryptString: (value) => {
      const cipher = createDecipheriv('aes-256-gcm', key, value.subarray(0, 12))
      cipher.setAuthTag(value.subarray(12, 28))
      return Buffer.concat([cipher.update(value.subarray(28)), cipher.final()]).toString('utf8')
    }
  }
  const store = new SessionStore(root, secrets, 'darwin')
  const document: SessionDocument = {
    active: {
      baseUrl: 'https://enterprise.test',
      token: randomUUID(),
      sessionRef: randomUUID(),
      enterpriseId: randomUUID(),
      purpose: 'NORMAL',
      expiresAt: '2026-10-13T12:00:00Z',
      user: {
        id: '7',
        login: 'employee',
        name: '员工',
        role: 'EMPLOYEE',
        state: 'ACTIVE',
        version: 1
      }
    },
    pendingLogout: []
  }
  return { root, secrets, store, document, file: join(root, 'enterprise/session.json') }
}

describe('Main private enterprise session persistence', () => {
  it('persists the native Key and its own deadline only inside the existing encrypted document', async () => {
    const f = await setup(),
      key = 'sk-' + randomUUID().replaceAll('-', '')
    const credential = {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      expiresAt: '2026-10-13T12:00:05Z',
      key
    } as const
    f.document.active!.modelCredential = credential
    await f.store.write(f.document)
    expect((await f.store.read()).active?.modelCredential).toEqual(credential)
    const content = await readFile(f.file, 'utf8')
    for (const text of [key, credential.contract, credential.expiresAt])
      expect(content).not.toContain(text)
    expect(await readdir(join(f.root, 'enterprise'))).toEqual(['session.json'])
  })
  it('rejects native credentials in a password-change document and secret material in non-ready states', async () => {
    const f = await setup()
    f.document.active!.purpose = 'PASSWORD_CHANGE'
    f.document.active!.modelCredential = {
      contract: 'LITELLM_SESSION_V1',
      state: 'READY',
      expiresAt: '2026-10-13T12:00:05Z',
      key: 'sk-' + randomUUID().replaceAll('-', '')
    }
    await expect(f.store.write(f.document)).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE'
    })
    f.document.active!.purpose = 'NORMAL'
    const invalid = {
      ...f.document,
      active: {
        ...f.document.active!,
        modelCredential: { ...f.document.active!.modelCredential, state: 'PENDING' }
      }
    }
    await expect(f.store.write(invalid as SessionDocument)).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE'
    })
  })
  it('atomically persists only encrypted content with private directory and file modes', async () => {
    const f = await setup()
    expect(await f.store.read()).toEqual({ active: null, pendingLogout: [] })
    await f.store.write(f.document)
    expect(await f.store.read()).toEqual(f.document)
    const content = await readFile(f.file, 'utf8')
    expect(Object.keys(JSON.parse(content))).toEqual(['version', 'encrypted'])
    for (const text of [
      f.document.active!.token,
      f.document.active!.sessionRef,
      'employee',
      'enterprise.test'
    ])
      expect(content).not.toContain(text)
    expect((await stat(f.file)).mode & 0o777).toBe(0o600)
    expect((await stat(join(f.root, 'enterprise'))).mode & 0o777).toBe(0o700)
    expect(await readdir(join(f.root, 'enterprise'))).toEqual(['session.json'])
  })
  it('round trips inactive logout intent without adopting it as an active session', async () => {
    const f = await setup(),
      pending = { baseUrl: f.document.active!.baseUrl, token: f.document.active!.token }
    await f.store.write({ active: null, pendingLogout: [pending] })
    expect(await f.store.read()).toEqual({ active: null, pendingLogout: [pending] })
  })
  it.each(['OPEN', 'CLEAN'] as const)(
    'keeps run checkpoint %s only inside the encrypted document',
    async (runState) => {
      const f = await setup()
      const document = { ...f.document, runState }
      await f.store.write(document)
      expect(await f.store.read()).toEqual(document)
      expect(Object.keys(JSON.parse(await readFile(f.file, 'utf8')))).toEqual([
        'version',
        'encrypted'
      ])
    }
  )
  it('refuses unavailable encryption before creating any session file', async () => {
    const f = await setup()
    f.secrets.isEncryptionAvailable = () => false
    await expect(f.store.write(f.document)).rejects.toMatchObject({
      code: 'SECURE_STORAGE_UNAVAILABLE'
    })
    expect(await readdir(f.root)).toEqual([])
  })
  it.each(['basic_text', 'unknown', undefined])(
    'refuses Linux plaintext or unknown backend %s',
    async (backend) => {
      const f = await setup()
      f.secrets.getSelectedStorageBackend = () => backend ?? ''
      const linux = new SessionStore(f.root, f.secrets, 'linux')
      await expect(linux.read()).rejects.toMatchObject({ code: 'SECURE_STORAGE_UNAVAILABLE' })
    }
  )
  it('refuses tampered encrypted content and emits only the fixed error', async () => {
    const f = await setup()
    await f.store.write(f.document)
    await writeFile(
      f.file,
      JSON.stringify({ version: 1, encrypted: randomBytes(64).toString('base64') })
    )
    await expect(f.store.read()).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE',
      message: '企业会话存储无法读取或保存，请检查应用数据目录。'
    })
  })
  it('does not follow a leaf symlink or overwrite its external target', async () => {
    const f = await setup()
    await mkdir(join(f.root, 'enterprise'), { mode: 0o700 })
    const outside = join(f.root, 'untouched')
    await writeFile(outside, 'unchanged')
    await symlink(outside, f.file)
    await expect(f.store.read()).rejects.toMatchObject({ code: 'SESSION_STORAGE_UNAVAILABLE' })
    await expect(f.store.write(f.document)).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE'
    })
    expect(await readFile(outside, 'utf8')).toBe('unchanged')
  })
  it('refuses linked or shared enterprise directories', async () => {
    const f = await setup(),
      outside = join(f.root, 'other')
    await mkdir(outside)
    await symlink(outside, join(f.root, 'enterprise'))
    await expect(f.store.write(f.document)).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE'
    })
    await rm(join(f.root, 'enterprise'))
    await mkdir(join(f.root, 'enterprise'), { mode: 0o755 })
    await expect(f.store.read()).rejects.toMatchObject({ code: 'SESSION_STORAGE_UNAVAILABLE' })
  })
  it('refuses shared file permissions instead of decrypting', async () => {
    const f = await setup()
    await f.store.write(f.document)
    await chmod(f.file, 0o644)
    const decrypt = vi.spyOn(f.secrets, 'decryptString')
    await expect(f.store.read()).rejects.toMatchObject({ code: 'SESSION_STORAGE_UNAVAILABLE' })
    expect(decrypt).not.toHaveBeenCalled()
  })
  it('retains the original encrypted document and cleans temporary files after encryption failure', async () => {
    const f = await setup()
    await f.store.write(f.document)
    const original = await readFile(f.file, 'utf8')
    f.secrets.encryptString = () => {
      throw new Error('secret backend details')
    }
    await expect(f.store.write({ active: null, pendingLogout: [] })).rejects.toMatchObject({
      code: 'SESSION_STORAGE_UNAVAILABLE'
    })
    expect(await readFile(f.file, 'utf8')).toBe(original)
    expect(await readdir(join(f.root, 'enterprise'))).toEqual(['session.json'])
  })
})
