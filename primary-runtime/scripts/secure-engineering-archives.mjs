import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { appendFile, open, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'

const ivBytes = 12
const tagBytes = 16
const algorithm = 'aes-256-gcm'

const [mode, directory] = process.argv.slice(2)
if (!directory || !['encrypt', 'decrypt'].includes(mode)) {
  throw new Error('Usage: secure-engineering-archives.mjs <encrypt|decrypt> <artifact directory>')
}

const encodedKey = process.env.DASWORK_ENGINEERING_ARTIFACT_KEY
if (!/^[a-f0-9]{64}$/u.test(encodedKey ?? '')) {
  throw new Error('Missing engineering artifact encryption key')
}
const key = Buffer.from(encodedKey, 'hex')
const suffix = mode === 'encrypt' ? '.zip' : '.zip.enc'
const archives = (await readdir(resolve(directory), { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile() && entry.name.endsWith(suffix))
  .map(entry => join(entry.parentPath, entry.name))

if (archives.length === 0) {
  throw new Error('No engineering archives found for ' + mode)
}

for (const archive of archives) {
  const destination = mode === 'encrypt' ? archive + '.enc' : archive.slice(0, -4)
  const temporary = destination + '.' + randomBytes(8).toString('hex') + '.partial'
  try {
    if (mode === 'encrypt') {
      await encryptArchive(archive, temporary)
    } else {
      await decryptArchive(archive, temporary)
    }
    await rename(temporary, destination)
    await rm(archive)
  } finally {
    await rm(temporary, { force: true })
  }
}

async function encryptArchive(source, destination) {
  const iv = randomBytes(ivBytes)
  const cipher = createCipheriv(algorithm, key, iv)
  await writeFile(destination, iv, { flag: 'wx', mode: 0o600 })
  await pipeline(createReadStream(source), cipher, createWriteStream(destination, { flags: 'a' }))
  await appendFile(destination, cipher.getAuthTag())
}

async function decryptArchive(source, destination) {
  const file = await open(source, 'r')
  const iv = Buffer.alloc(ivBytes)
  const tag = Buffer.alloc(tagBytes)
  let ciphertextEnd
  try {
    const { size } = await file.stat()
    if (size <= ivBytes + tagBytes) {
      throw new Error('Encrypted engineering archive is incomplete')
    }
    ciphertextEnd = size - tagBytes
    await file.read(iv, 0, iv.length, 0)
    await file.read(tag, 0, tag.length, ciphertextEnd)
  } finally {
    await file.close()
  }

  const decipher = createDecipheriv(algorithm, key, iv)
  decipher.setAuthTag(tag)
  await pipeline(
    createReadStream(source, { start: ivBytes, end: ciphertextEnd - 1 }),
    decipher,
    createWriteStream(destination, { flags: 'wx', mode: 0o600 })
  )
}
