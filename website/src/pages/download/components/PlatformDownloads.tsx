import { Download } from 'lucide-react'
import { type FC, useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import type { Architecture, PackageFormat, VersionData } from '@/hooks/useVersionData'
import { trackDownload } from '@/utils/analytics'
import type { DetectedArch } from '@/utils/systemDetection'
import type { Platform } from './PlatformTabs'

interface DownloadItemConfig {
  analyticsName: string
  url: string
  desc: string
  arch: Architecture
  format: PackageFormat
  sizeBytes: number
}

interface PlatformDownloadsProps {
  platform: Platform
  detectedArch?: DetectedArch | null
  versionData: VersionData | null
  loading: boolean
  autoDownload?: boolean
  autoDownloadReady?: boolean
}

const formatLabels: Record<PackageFormat, Record<Architecture, string>> = {
  exe: { x64: 'download_page.windows_standard', arm64: 'download_page.windows_standard_arm' },
  pkg: { x64: 'download_page.macos_intel', arm64: 'download_page.macos_apple' },
  dmg: { x64: 'download_page.macos_intel', arm64: 'download_page.macos_apple' },
  appimage: { x64: 'download_page.linux_appimage', arm64: 'download_page.linux_appimage_arm' },
  deb: { x64: 'download_page.linux_deb', arm64: 'download_page.linux_deb_arm' },
  snap: { x64: 'download_page.linux_snap', arm64: 'download_page.linux_snap_arm' }
}

const getDownloadItems = (
  platform: Platform,
  versionData: VersionData,
  t: (key: string) => string
): DownloadItemConfig[] =>
  versionData.assets
    .filter((asset) => asset.platform === platform)
    .map((asset) => {
      const marker = asset.fileName.indexOf('--dw1~')
      const analyticsName =
        marker < 0
          ? asset.fileName
          : asset.fileName.slice(0, marker) + asset.fileName.slice(asset.fileName.lastIndexOf('.'))
      return {
        analyticsName,
        url: asset.url,
        desc: t(formatLabels[asset.format][asset.arch]),
        arch: asset.arch,
        format: asset.format,
        sizeBytes: asset.sizeBytes
      }
    })

function packageDetails(item: DownloadItemConfig, language: string) {
  const size = new Intl.NumberFormat(language, { maximumFractionDigits: 1 }).format(item.sizeBytes / 1024 ** 2)
  return `${item.format === 'appimage' ? 'AppImage' : item.format.toUpperCase()} · ${item.arch === 'arm64' ? 'ARM64' : 'x64'} · ${size} MiB`
}

const PrimarySkeleton: FC = () => {
  return (
    <div className="border-border border-b p-4 sm:px-8 sm:py-8">
      <div className="mx-auto h-12 w-full max-w-72 animate-pulse rounded-full bg-black/10 dark:bg-white/10" />
    </div>
  )
}

const pickRecommendedItem = (
  items: DownloadItemConfig[],
  platform: Platform,
  detectedArch: DetectedArch | null
): DownloadItemConfig | undefined => {
  const arch = detectedArch === 'ia32' ? 'x64' : (detectedArch ?? (platform === 'macos' ? 'arm64' : 'x64'))
  const candidates = items.filter((item) => item.arch === arch)
  const compatible = detectedArch ? candidates : candidates.length ? candidates : items
  return compatible.find((item) => item.format === 'appimage') ?? compatible[0]
}

type PlatformDownloadPrimaryProps = PlatformDownloadsProps

export const PlatformDownloadPrimary: FC<PlatformDownloadPrimaryProps> = ({
  platform,
  detectedArch = null,
  versionData,
  loading,
  autoDownload = false,
  autoDownloadReady = true
}) => {
  const { t, i18n } = useTranslation()
  const autoDownloadTriggeredRef = useRef(false)

  const items = versionData ? getDownloadItems(platform, versionData, t) : []
  const recommendedItem = pickRecommendedItem(items, platform, detectedArch)

  useEffect(() => {
    if (
      detectedArch === 'ia32' ||
      !autoDownload ||
      !autoDownloadReady ||
      loading ||
      !recommendedItem?.url ||
      autoDownloadTriggeredRef.current
    ) {
      return
    }

    autoDownloadTriggeredRef.current = true
    trackDownload({ platform, packageName: recommendedItem.analyticsName, trigger: 'auto' })
    window.location.href = recommendedItem.url
  }, [
    detectedArch,
    autoDownload,
    autoDownloadReady,
    loading,
    recommendedItem?.url,
    recommendedItem?.analyticsName,
    platform
  ])

  if (loading) {
    return <PrimarySkeleton />
  }

  if (!versionData) return null

  if (!recommendedItem) {
    return (
      <p className="text-muted-foreground px-5 py-8 text-center text-sm">{t('download_page.package_unavailable')}</p>
    )
  }

  return (
    <div className="border-border border-b p-4 sm:px-8 sm:py-8">
      <Button
        size="lg"
        onClick={() => {
          trackDownload({ platform, packageName: recommendedItem.analyticsName, trigger: 'button' })
          window.location.href = recommendedItem.url
        }}
        className="bg-foreground text-background hover:bg-foreground/85 mx-auto flex h-12 w-auto min-w-64 gap-2 rounded-full px-8 text-sm sm:min-w-72">
        <Download className="h-4 w-4" />
        {t('download_page.download_now', { package: recommendedItem.desc })}
      </Button>
      <p className="text-muted-foreground mt-2 text-center text-xs">{packageDetails(recommendedItem, i18n.language)}</p>
    </div>
  )
}

type PlatformDownloadOptionsProps = Pick<
  PlatformDownloadsProps,
  'platform' | 'detectedArch' | 'versionData' | 'loading'
>

export const PlatformDownloadOptions: FC<PlatformDownloadOptionsProps> = ({
  platform,
  detectedArch = null,
  versionData,
  loading
}) => {
  const { t, i18n } = useTranslation()

  const items = versionData ? getDownloadItems(platform, versionData, t) : []
  const recommendedItem = pickRecommendedItem(items, platform, detectedArch)
  const otherItems = recommendedItem ? items.filter((item) => item.url !== recommendedItem.url) : items

  if (loading || !versionData) return null

  return (
    <div>
      {otherItems.length > 0 && (
        <div id="other-download-packages" className="bg-secondary/20 divide-border divide-y">
          {otherItems.map((item) => (
            <button
              type="button"
              key={item.url}
              onClick={() => {
                trackDownload({ platform, packageName: item.analyticsName, trigger: 'button' })
                window.location.href = item.url
              }}
              className="group hover:bg-secondary/55 flex w-full min-w-0 cursor-pointer items-center justify-between gap-4 px-5 py-3.5 text-left transition-colors">
              <div className="min-w-0 flex-1">
                <div className="text-foreground text-sm font-medium">{item.desc}</div>
                <div className="text-muted-foreground mt-1 text-xs">{packageDetails(item, i18n.language)}</div>
              </div>
              <Download className="text-muted-foreground group-hover:text-primary h-4 w-4 shrink-0 transition-colors dark:text-white/60" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
