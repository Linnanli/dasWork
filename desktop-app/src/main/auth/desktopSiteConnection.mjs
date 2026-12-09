/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { createPublicKey, sign, verify } from 'node:crypto'
import { isIPv4 } from 'node:net'

const connectionPattern =
  /--dw1~([A-Za-z0-9_.-]+)~([A-Za-z0-9_-]{86})(?:(?: \([1-9]\d*\))?\.(?:pkg|exe|AppImage|deb|snap))?$/u
const payload = (url) => Buffer.from('daswork-enterprise-site-v1\n' + url)

export function normalizeEnterpriseSiteUrl(value, allowLoopback = false) {
  const url = new URL(value)
  const loopback = ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname)
  if (
    (url.protocol !== 'https:' && !(allowLoopback && loopback && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    /%|\/\/|\\/.test(url.pathname)
  ) {
    throw new Error('Invalid enterprise service URL')
  }
  return url.toString().replace(/\/+$/, '')
}

export function signSiteConnection(value, privateKey) {
  const url = normalizeEnterpriseSiteUrl(value)
  const ipv4 = /^https:\/\/([0-9.]+)\/api$/u.exec(url)?.[1]
  const address = ipv4 && isIPv4(ipv4) ? ipv4 : Buffer.from(url).toString('base64url')
  return '--dw1~' + address + '~' + sign(null, payload(url), privateKey).toString('base64url')
}

export function verifySiteConnection(input, publicKey) {
  if (!publicKey || !input || input.length > 255) return undefined
  const match = connectionPattern.exec(input.trim())
  if (!match) return undefined
  try {
    const [, address, signature] = match
    const url = isIPv4(address)
      ? 'https://' + address + '/api'
      : Buffer.from(address, 'base64url').toString('utf8')
    if (
      normalizeEnterpriseSiteUrl(url) !== url ||
      (!isIPv4(address) && Buffer.from(url).toString('base64url') !== address)
    )
      return undefined
    const key = createPublicKey({
      key: Buffer.from(publicKey, 'base64url'),
      format: 'der',
      type: 'spki'
    })
    return key.asymmetricKeyType === 'ed25519' &&
      verify(null, payload(url), key, Buffer.from(signature, 'base64url'))
      ? url
      : undefined
  } catch {
    return undefined
  }
}

export function downloadName(original, connection) {
  const extension = original.lastIndexOf('.')
  const name = original.slice(0, extension) + connection + original.slice(extension)
  if (name.length > 240) throw new Error('Installer filename is too long. Use a shorter site URL.')
  return name
}
