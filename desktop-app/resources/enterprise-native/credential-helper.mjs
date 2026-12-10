import { createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { createConnection } from 'node:net'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Standalone native auth.command entry, no application imports. */
const profile = 'MAIN_NATIVE_CREDENTIAL_CHANNEL_V1'
const fail = () => new Error('Native credential unavailable')
const exact = (value, fields) =>
  value &&
  typeof value === 'object' &&
  !Array.isArray(value) &&
  Object.keys(value).join(',') === fields.join(',')
const hex = (value, size) =>
  typeof value === 'string' && new RegExp(`^[0-9a-f]{${size}}$`).test(value)
const mac = (key, ...parts) =>
  createHmac('sha256', key)
    .update([profile, ...parts, ''].join('\n'), 'ascii')
    .digest('hex')
async function main() {
  const args = process.argv.slice(2)
  if (args.length !== 1 || !['--get', '--probe'].includes(args[0])) throw fail()
  const rawDescriptor = process.env.DASWORK_NATIVE_CREDENTIAL_CHANNEL ?? ''
  const descriptor = JSON.parse(rawDescriptor)
  if (
    JSON.stringify(descriptor) !== rawDescriptor ||
    !exact(descriptor, ['v', 'host', 'port', 'c']) ||
    descriptor.v !== 1 ||
    descriptor.host !== '127.0.0.1' ||
    !Number.isInteger(descriptor.port) ||
    descriptor.port < 1 ||
    descriptor.port > 65535 ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(descriptor.c) ||
    !hex(process.env.DASWORK_NATIVE_CREDENTIAL_KEY, 64)
  )
    throw fail()
  const master = Buffer.from(process.env.DASWORK_NATIVE_CREDENTIAL_KEY, 'hex')
  delete process.env.DASWORK_NATIVE_CREDENTIAL_KEY
  delete process.env.DASWORK_NATIVE_CREDENTIAL_CHANNEL
  const authKey = createHmac('sha256', master).update('AUTH_V1').digest()
  const replyKey = createHmac('sha256', master).update('ENCRYPTED_REPLY_V1').digest()
  const purpose = args[0] === '--get' ? 'GET' : 'PROBE',
    clientNonce = randomBytes(32).toString('hex')
  const socket = createConnection({ host: '127.0.0.1', port: descriptor.port })
  let plain, tentative, timer
  try {
    await new Promise((done, reject) => {
      let buffer = Buffer.alloc(0),
        serverNonce,
        complete = false
      timer = setTimeout(() => reject(fail()), 2000)
      socket.on('error', () => reject(fail()))
      socket.on('close', () => {
        if (!complete) reject(fail())
      })
      socket.on('data', (part) => {
        try {
          if (complete || buffer.length + part.length > 4096) throw fail()
          buffer = Buffer.concat([buffer, part])
          const end = buffer.indexOf(10)
          if (end < 0) return
          if (end !== buffer.length - 1) throw fail()
          if (buffer.some((byte) => byte > 127)) throw fail()
          const text = buffer.subarray(0, end).toString('ascii'),
            value = JSON.parse(text)
          if (JSON.stringify(value) !== text) throw fail()
          buffer = Buffer.alloc(0)
          if (!serverNonce) {
            if (
              !exact(value, ['v', 'c', 'n', 'm']) ||
              value.v !== 1 ||
              value.c !== descriptor.c ||
              !hex(value.n, 64) ||
              !hex(value.m, 64) ||
              !timingSafeEqual(
                Buffer.from(value.m, 'hex'),
                Buffer.from(mac(authKey, 'HELLO', descriptor.c, value.n), 'hex')
              )
            )
              throw fail()
            serverNonce = value.n
            socket.write(
              JSON.stringify({
                v: 1,
                c: descriptor.c,
                n: clientNonce,
                purpose,
                m: mac(authKey, 'REQUEST', descriptor.c, serverNonce, clientNonce, purpose)
              }) + '\n'
            )
          } else {
            if (
              !exact(value, ['v', 'iv', 'data', 'tag']) ||
              value.v !== 1 ||
              !hex(value.iv, 24) ||
              !hex(value.tag, 32) ||
              typeof value.data !== 'string' ||
              value.data.length > 2048 ||
              Buffer.from(value.data, 'base64').toString('base64') !== value.data
            )
              throw fail()
            const decipher = createDecipheriv('aes-256-gcm', replyKey, Buffer.from(value.iv, 'hex'))
            decipher.setAAD(
              Buffer.from(
                [profile, 'REPLY', descriptor.c, serverNonce, clientNonce, purpose, ''].join('\n'),
                'ascii'
              )
            )
            decipher.setAuthTag(Buffer.from(value.tag, 'hex'))
            tentative = decipher.update(Buffer.from(value.data, 'base64'))
            plain = Buffer.concat([tentative, decipher.final()])
            tentative.fill(0)
            complete = true
            clearTimeout(timer)
            done()
          }
        } catch {
          clearTimeout(timer)
          reject(fail())
        }
      })
    })
    const split = plain.indexOf(10)
    if (split < 0 || split > 512) throw fail()
    const text = plain.subarray(0, split).toString('ascii'),
      header = JSON.parse(text),
      token = plain.subarray(split + 1)
    if (JSON.stringify(header) !== text) throw fail()
    if (purpose === 'PROBE') {
      if (
        !exact(header, ['v', 'kind']) ||
        header.v !== 1 ||
        header.kind !== 'READY' ||
        token.length
      )
        throw fail()
      await new Promise((done, reject) =>
        process.stdout.write('READY\n', (error) => (error ? reject(fail()) : done()))
      )
    } else {
      const session =
        exact(header, ['v', 'kind', 'profile', 'fingerprint', 'expiresAt']) &&
        header.v === 2 &&
        header.profile === 'LITELLM_SESSION_V1'
      const legacy = exact(header, ['v', 'kind', 'fingerprint', 'expiresAt']) && header.v === 1
      if (
        (!session && !legacy) ||
        header.kind !== 'TOKEN' ||
        !hex(header.fingerprint, 64) ||
        !Number.isFinite(Date.parse(header.expiresAt)) ||
        Date.parse(header.expiresAt) <= Date.now() ||
        (legacy && Date.parse(header.expiresAt) - Date.now() > 300_000) ||
        token.length < 19 ||
        token.length > 259 ||
        !token.subarray(0, 3).equals(Buffer.from('sk-')) ||
        !token.every(
          (value) =>
            (value >= 65 && value <= 90) ||
            (value >= 97 && value <= 122) ||
            (value >= 48 && value <= 57) ||
            value === 45 ||
            value === 95
        ) ||
        createHash('sha256').update(token).digest('hex') !== header.fingerprint
      )
        throw fail()
      await new Promise((done, reject) =>
        process.stdout.write(token, (error) => (error ? reject(fail()) : done()))
      )
    }
  } finally {
    clearTimeout(timer)
    socket.destroy()
    tentative?.fill(0)
    master.fill(0)
    authKey.fill(0)
    replyKey.fill(0)
    plain?.fill(0)
  }
}
main().catch(() => {
  process.stderr.write('Native credential unavailable\n')
  process.exitCode = 1
})
