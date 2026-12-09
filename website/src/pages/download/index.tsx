import { ExternalLink, Laptop } from 'lucide-react'
import { type FC, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'

import Footer from '@/components/website/Footer'
import { usePageMeta } from '@/hooks/usePageMeta'
import { useVersionData } from '@/hooks/useVersionData'
import { type DetectedArch, detectPlatform, detectSystem, isMobileDevice } from '@/utils/systemDetection'
import { isEnglishSite } from '@/utils/urls'
import Changelog from './components/Changelog'
// import MobileDownloads from './components/MobileDownloads'
import { PlatformDownloadOptions, PlatformDownloadPrimary } from './components/PlatformDownloads'
import PlatformTabs, { type Platform } from './components/PlatformTabs'
import VersionInfo from './components/VersionInfo'

interface DownloadPageProps {
  edition?: 'stable' | 'v1' | 'v2'
}

const DownloadPage: FC<DownloadPageProps> = ({ edition = 'stable' }) => {
  const { t, i18n } = useTranslation()
  const [searchParams] = useSearchParams()
  const platformParam = searchParams.get('platform')
  const archParam = searchParams.get('arch')

  const isV2 = edition === 'v2'
  const isV1 = edition === 'v1'
  const { loading, error, versionData } = useVersionData({
    releaseLine: isV1 ? 'v1' : 'stable',
    exactMajorVersion: isV1 ? 1 : undefined,
    minimumMajorVersion: isV2 ? 2 : undefined
  })
  const [activePlatform, setActivePlatform] = useState<Platform>(() => {
    if (platformParam === 'windows' || platformParam === 'macos' || platformParam === 'linux') {
      return platformParam
    }
    return 'windows'
  })
  const [detectedPlatform, setDetectedPlatform] = useState<Platform | null>(null)
  const [detectedArch, setDetectedArch] = useState<DetectedArch | null>(null)
  const [systemDetectionReady, setSystemDetectionReady] = useState(false)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed'>()
  const connectionFile = versionData?.assets.find((asset) => asset.fileName.includes('--dw1~'))?.fileName
  const userSelectedPlatformRef = useRef(false)
  const isMobile = isMobileDevice()
  usePageMeta(isV1 ? 'downloadV1' : isV2 ? 'downloadV2' : 'download')
  const autoDownloadRequested = searchParams.get('autodownload')?.toLowerCase() === 'true'
  // 旧链接显式请求移动端时，避免自动下载桌面安装包。
  const autoDownloadAllowed = autoDownloadRequested && !isMobile && platformParam !== 'mobile'

  useEffect(() => {
    let cancelled = false
    userSelectedPlatformRef.current = false
    setSystemDetectionReady(false)
    setDetectedPlatform(null)
    setDetectedArch(null)

    // Optional debug overrides: /download?platform=windows&arch=arm64
    // platform: windows|macos|linux
    // arch: arm64|x64|ia32|unknown|null
    const overridePlatform =
      platformParam === 'windows' || platformParam === 'macos' || platformParam === 'linux' ? platformParam : null

    const overrideArch: DetectedArch | null =
      archParam === 'arm64'
        ? 'arm64'
        : archParam === 'x64'
          ? 'x64'
          : archParam === 'ia32'
            ? 'ia32'
            : archParam === 'null' || archParam === 'unknown'
              ? null
              : null

    if (overridePlatform) {
      setDetectedPlatform(overridePlatform)
      setActivePlatform(overridePlatform)
      setDetectedArch(overrideArch)
      setSystemDetectionReady(true)
      return
    }

    // Fast path: sync OS detection for immediate UX.
    setActivePlatform('windows')
    const detected = detectPlatform()
    if (detected) {
      setDetectedPlatform(detected)
      if (!userSelectedPlatformRef.current) {
        setActivePlatform(detected)
      }
    }

    // Best-effort: async architecture detection (UA-CH/WebGL heuristics etc.).
    void (async () => {
      const system = await detectSystem()
      if (cancelled) return

      if (!system) {
        setSystemDetectionReady(true)
        return
      }

      setDetectedPlatform(system.platform)
      if (!userSelectedPlatformRef.current) {
        setActivePlatform(system.platform)
      }
      setDetectedArch(system.arch)
      setSystemDetectionReady(true)
    })()

    return () => {
      cancelled = true
    }
  }, [platformParam, archParam])

  return (
    <div className="bg-background min-h-screen overflow-hidden">
      <section className="pt-36 pb-40 sm:pt-40 sm:pb-44">
        <div className="mx-auto max-w-5xl px-4 text-center sm:px-6 lg:px-8">
          <div className="mx-auto max-w-3xl">
            <h1 className="text-3xl leading-tight font-semibold tracking-tight text-black sm:text-5xl dark:text-white">
              {isMobile ? t('mobile_download.desktop_title') : 'Das Work'}
              {versionData && ` ${versionData.version}`}
            </h1>
            <VersionInfo
              versionData={versionData}
              loading={loading}
              changelog={<Changelog versionData={versionData} />}
              unavailableMessage={error ? t('download_page.version_error') : undefined}
            />
            {error && (
              <button type="button" className="mt-3 text-sm underline" onClick={() => window.location.reload()}>
                {t('download_page.retry')}
              </button>
            )}
          </div>

          {isMobile && (
            <div className="mx-auto mt-5 flex max-w-md items-start justify-center gap-2 text-xs text-black/55 dark:text-white/60">
              <Laptop className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{t('download_page.mobile_hint')}</span>
            </div>
          )}

          <div className="border-border bg-card mx-auto mt-9 max-w-3xl overflow-hidden rounded-3xl border text-left shadow-sm dark:border-white/15">
            <PlatformTabs
              activePlatform={activePlatform}
              detectedPlatform={detectedPlatform}
              detectedArch={detectedArch}
              onPlatformChange={(platform) => {
                userSelectedPlatformRef.current = true
                setActivePlatform(platform)
              }}
            />

            {/* 移动端下载卡片暂时隐藏。
            <MobileDownloads />
            */}
            <PlatformDownloadPrimary
              platform={activePlatform}
              detectedArch={detectedPlatform === activePlatform ? detectedArch : null}
              versionData={versionData}
              loading={loading}
              autoDownload={autoDownloadAllowed && detectedPlatform === activePlatform}
              autoDownloadReady={systemDetectionReady}
            />
            <PlatformDownloadOptions
              platform={activePlatform}
              detectedArch={detectedPlatform === activePlatform ? detectedArch : null}
              versionData={versionData}
              loading={loading}
            />
            {connectionFile && (
              <div className="border-border border-t p-4 text-center text-sm">
                <button
                  type="button"
                  className="underline underline-offset-4"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(connectionFile)
                      setCopyStatus('copied')
                    } catch {
                      setCopyStatus('failed')
                    }
                  }}>
                  {t('download_page.copy_connection')}
                </button>
                {copyStatus && (
                  <p role="status" className="text-muted-foreground mt-2">
                    {t(
                      copyStatus === 'copied'
                        ? 'download_page.connection_copied'
                        : 'download_page.connection_copy_failed'
                    )}
                  </p>
                )}
              </div>
            )}
          </div>

          {isEnglishSite(i18n.resolvedLanguage || i18n.language) && (
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-5 gap-y-2">
              <a
                href="https://discord.gg/wez8HtpxqQ"
                target="_blank"
                rel="noopener noreferrer"
                className="text-muted-foreground hover:text-foreground inline-flex items-center gap-1.5 text-sm underline-offset-4 transition-colors hover:underline">
                {t('download_page.join_discord')}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          )}
        </div>
      </section>
      <Footer />
    </div>
  )
}

export default DownloadPage
