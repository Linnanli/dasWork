import { createPrivateKey, createPublicKey } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { signSiteConnection } from '../src/main/auth/desktopSiteConnection.mjs'

const [keyFile, site] = process.argv.slice(2)
if (!keyFile || !site)
  throw new Error('Usage: node sign-desktop-site.mjs PRIVATE_KEY_PEM HTTPS_BASE')
const key = createPrivateKey(await readFile(keyFile))
if (key.asymmetricKeyType !== 'ed25519') throw new Error('Expected an Ed25519 private key')
const publicKey = createPublicKey(key).export({ format: 'der', type: 'spki' }).toString('base64url')
const connection = signSiteConnection(site, key)
console.log(JSON.stringify({ publicKey, connection }, null, 2))
