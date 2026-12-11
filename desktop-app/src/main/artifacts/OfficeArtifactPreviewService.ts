import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { officeFontConfigFile } from '../../../../primary-runtime/bundle-manifest.mjs'
import {
  ARTIFACT_PREVIEW_API_VERSION,
  ARTIFACT_PREVIEW_MAX_BYTES,
  officeArtifactFormat,
  type ArtifactOfficePdfResult
} from '../../shared/artifactPreviewApi'
import type { WorkspaceDependencyLoadResult } from '../primaryRuntime'
import type { ArtifactPreviewSourceService } from './ArtifactPreviewSourceService'

const runFile = promisify(execFile)
const PREVIEW_TIMEOUT_MS = 45_000
const profileSettings = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry">
  <item oor:path="/org.openoffice.Office.Common/Security/Scripting">
    <prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop>
  </item>
  <item oor:path="/org.openoffice.Office.Writer/Content/Update">
    <prop oor:name="Link" oor:op="fuse"><value>2</value></prop>
  </item>
</oor:items>`

type Options = {
  artifacts: Pick<ArtifactPreviewSourceService, 'readSnapshot'>
  loadDependencies(): Promise<WorkspaceDependencyLoadResult>
}

export class OfficeArtifactPreviewService {
  constructor(private readonly options: Options) {}

  async render(sourceId: string): Promise<ArtifactOfficePdfResult> {
    const snapshot = await this.options.artifacts.readSnapshot(sourceId)
    const result = { version: ARTIFACT_PREVIEW_API_VERSION, sourceId }
    if ('unavailable' in snapshot) return { ...result, unavailable: snapshot.unavailable }
    const { metadata } = snapshot
    const format = officeArtifactFormat(metadata.name)
    if (format !== 'docx' && format !== 'pptx') {
      throw new Error('PDF 预览仅支持 DOCX 和 PPTX。')
    }
    if ('tooLarge' in snapshot) {
      return {
        ...result,
        metadata,
        content: {
          kind: 'too-large',
          size: snapshot.tooLarge,
          limit: ARTIFACT_PREVIEW_MAX_BYTES,
          generation: metadata.generation
        }
      }
    }

    const dependencies = await this.options.loadDependencies().catch(() => undefined)
    const soffice = dependencies?.binaries.soffice
    if (!soffice) throw new Error('Office 预览需要已安装的 Primary Runtime。')

    const root = await mkdtemp(join(tmpdir(), 'daswork-office-preview-'))
    try {
      const input = join(root, `source.${format}`)
      const profile = join(root, 'profile')
      await mkdir(join(profile, 'user'), { recursive: true })
      await writeFile(join(profile, 'user', 'registrymodifications.xcu'), profileSettings)
      await writeFile(input, snapshot.bytes)
      const font = dependencies?.fonts['noto-sans-cjk-sc']
      await convertOfficeToPdf(soffice, root, profile, input, format, font)

      const base64 = (await readPdf(join(root, 'source.pdf'))).toString('base64')
      return {
        ...result,
        metadata,
        content:
          format === 'pptx'
            ? { kind: 'pptx-pdf', base64, presentationBase64: snapshot.bytes.toString('base64') }
            : { kind: 'docx-pdf', base64 }
      }
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  }
}

async function convertOfficeToPdf(
  soffice: string,
  root: string,
  profile: string,
  input: string,
  format: 'docx' | 'pptx',
  font: string | undefined
): Promise<void> {
  const filter = format === 'docx' ? 'Office Open XML Text' : 'Impress MS PowerPoint 2007 XML'
  // Match the native slide indexes used by navigation and annotations, including hidden slides.
  const output =
    format === 'docx'
      ? 'pdf:writer_pdf_Export'
      : 'pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"}}'
  try {
    await runFile(
      soffice,
      [
        ...(process.platform === 'darwin' ? ['-env:DASWORK_HEADLESS_NO_IPC=1'] : []),
        `-env:UserInstallation=${pathToFileURL(profile).href}`,
        '--headless',
        '--nologo',
        '--norestore',
        `--infilter=${filter}`,
        '--convert-to',
        output,
        '--outdir',
        root,
        input
      ],
      {
        cwd: root,
        env:
          font && process.platform !== 'win32'
            ? { ...process.env, FONTCONFIG_FILE: join(dirname(font), officeFontConfigFile) }
            : undefined,
        windowsHide: true,
        timeout: PREVIEW_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: 1024 * 1024
      }
    )
  } catch (cause) {
    const code = (cause as NodeJS.ErrnoException & { killed?: boolean }).code
    if ((cause as { killed?: boolean }).killed && code !== 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') {
      throw new Error('Office 文件转换超时。')
    }
    throw new Error(`LibreOffice 转换失败（${code ?? 'process'}）。`)
  }
}

async function readPdf(path: string): Promise<Buffer> {
  const info = await stat(path).catch(() => undefined)
  if (!info?.isFile()) throw new Error('LibreOffice 未生成有效的预览 PDF。')
  if (info.size > ARTIFACT_PREVIEW_MAX_BYTES) throw new Error('预览 PDF 超过 40 MiB。')
  const bytes = await readFile(path)
  if (bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('LibreOffice 未生成有效的预览 PDF。')
  }
  return bytes
}
