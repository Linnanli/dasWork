import { useEffect, useState } from 'react'

export type Platform = 'windows' | 'macos' | 'linux'
export type Architecture = 'x64' | 'arm64'
export type PackageFormat = 'exe' | 'pkg' | 'dmg' | 'appimage' | 'deb' | 'snap'

export interface Asset {
  id: string
  platform: Platform
  arch: Architecture
  format: PackageFormat
  fileName: string
  url: string
  sizeBytes: number
}

export interface VersionData {
  version: string
  publishedAt: string
  description: string
  assets: Asset[]
}

type ReleaseLine = 'stable' | 'v1'
interface State {
  loading: boolean
  error: boolean
  versionData: VersionData | null
}

const releaseEndpoint = import.meta.env.VITE_CLIENT_RELEASES_URL?.trim() || '/api/enterprise/public/client-releases'
const formats: Record<Platform, readonly PackageFormat[]> = {
  windows: ['exe'],
  macos: ['pkg', 'dmg'],
  linux: ['appimage', 'deb', 'snap']
}

function parseAsset(value: unknown, endpoint: URL): Asset | null {
  if (!value || typeof value !== 'object') return null
  const { id, platform, arch, format, fileName, sizeBytes } = value as Partial<Asset>
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) return null
  if (platform !== 'windows' && platform !== 'macos' && platform !== 'linux') return null
  if ((arch !== 'x64' && arch !== 'arm64') || !format || !formats[platform].includes(format)) return null
  if (
    typeof fileName !== 'string' ||
    !fileName ||
    typeof sizeBytes !== 'number' ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes <= 0
  )
    return null
  const url = new URL(endpoint)
  url.pathname = `${endpoint.pathname}/files/${id}`
  url.search = ''
  return { id, platform, arch, format, fileName, sizeBytes, url: url.href }
}

async function fetchRelease(releaseLine: ReleaseLine, signal: AbortSignal): Promise<VersionData | null> {
  const endpoint = new URL(releaseEndpoint, window.location.origin)
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('Invalid release endpoint')
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '')
  if (releaseLine === 'v1') endpoint.searchParams.set('major', '1')
  const response = await fetch(endpoint, { credentials: 'omit', cache: 'no-store', signal })
  if (response.status === 204) return null
  if (!response.ok) throw new Error(`Release service returned ${response.status}`)
  const data = await response.json()
  if (
    !data ||
    typeof data.version !== 'string' ||
    !/^(0|[1-9][0-9]{0,8})(\.(0|[1-9][0-9]{0,8})){2}$/.test(data.version) ||
    typeof data.description !== 'string' ||
    typeof data.publishedAt !== 'string' ||
    !Array.isArray(data.assets)
  ) {
    throw new Error('Invalid release manifest')
  }
  const publishedAt = new Date(data.publishedAt)
  const assets = (data.assets as unknown[]).map((item) => parseAsset(item, endpoint))
  if (!assets.length || assets.some((asset) => !asset) || Number.isNaN(publishedAt.getTime())) {
    throw new Error('Invalid release manifest')
  }
  return {
    version: `v${data.version}`,
    publishedAt: publishedAt.toLocaleDateString(),
    description: data.description,
    assets: assets.filter((asset): asset is Asset => asset !== null)
  }
}

export function useVersionData({
  releaseLine = 'stable',
  exactMajorVersion,
  minimumMajorVersion
}: {
  releaseLine?: ReleaseLine
  exactMajorVersion?: number
  minimumMajorVersion?: number
} = {}): State {
  const loading = { loading: true, error: false, versionData: null }
  const [result, setResult] = useState<{ line: ReleaseLine; state: State }>()
  useEffect(() => {
    const controller = new AbortController()
    fetchRelease(releaseLine, controller.signal).then(
      (versionData) => {
        if (!controller.signal.aborted)
          setResult({ line: releaseLine, state: { loading: false, error: false, versionData } })
      },
      () => {
        if (!controller.signal.aborted)
          setResult({ line: releaseLine, state: { loading: false, error: true, versionData: null } })
      }
    )
    return () => controller.abort()
  }, [releaseLine])

  if (!result || result.line !== releaseLine) return loading
  const state = result.state
  if (!state.versionData) return state
  const major = Number(state.versionData.version.slice(1).split('.')[0])
  if (
    (exactMajorVersion !== undefined && major !== exactMajorVersion) ||
    (minimumMajorVersion !== undefined && major < minimumMajorVersion)
  ) {
    return { loading: false, error: false, versionData: null }
  }
  return state
}
