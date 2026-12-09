/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { lstat, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const productName = 'daswork'
const checksumManifestName = 'SHA256SUMS'
export const releaseVersionPattern = /^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){2}$/u

export function releaseArtifactName(version, kind, arch) {
  const suffixByKind = {
    appimage: 'AppImage',
    deb: 'deb',
    nsis: 'exe',
    pkg: 'pkg',
    snap: 'snap'
  }
  const suffix = suffixByKind[kind]
  if (!suffix) throw new Error(`Unsupported release artifact kind: ${kind}`)

  const linuxX64ArtifactArch = { appimage: 'x86_64', deb: 'amd64', snap: 'amd64' }
  const artifactArch = arch === 'x64' ? (linuxX64ArtifactArch[kind] ?? arch) : arch
  const setupSuffix = kind === 'nsis' ? '-setup' : ''
  return `${productName}-${version}-${artifactArch}${setupSuffix}.${suffix}`
}

export function expectedReleaseAssetNames(version) {
  return [
    ...['pkg', 'nsis', 'appimage', 'deb', 'snap'].map((kind) =>
      releaseArtifactName(version, kind, 'x64')
    ),
    releaseArtifactName(version, 'pkg', 'arm64')
  ].sort()
}

export async function verifyReleaseAssets(assetDirectory, version) {
  const expectedNames = expectedReleaseAssetNames(version)
  const entries = await readdir(assetDirectory, { withFileTypes: true })
  const actualNames = entries
    .map((entry) => entry.name)
    .filter((name) => name !== checksumManifestName)
    .sort()

  if (JSON.stringify(actualNames) !== JSON.stringify(expectedNames)) {
    throw new Error(
      `Release assets do not match the ${version} manifest.\nExpected: ${expectedNames.join(', ')}\nActual: ${actualNames.join(', ')}`
    )
  }

  const checksumLines = []
  for (const name of expectedNames) {
    const assetPath = join(assetDirectory, name)
    const metadata = await lstat(assetPath)
    if (!metadata.isFile() || metadata.size === 0) {
      throw new Error(`Release asset must be a non-empty regular file: ${name}`)
    }
    const checksum = await sha256File(assetPath)
    checksumLines.push(`${checksum}  ${name}`)
  }

  const manifestPath = join(assetDirectory, checksumManifestName)
  await writeFile(manifestPath, `${checksumLines.join('\n')}\n`, 'utf8')
  return { assetNames: expectedNames, manifestPath }
}

async function sha256File(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export { checksumManifestName }
