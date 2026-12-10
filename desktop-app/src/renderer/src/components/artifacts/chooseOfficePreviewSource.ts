import {
  ARTIFACT_PREVIEW_API_VERSION,
  officeArtifactFormat,
  type OfficeArtifactFormat
} from '../../../../shared/artifactPreviewApi'

export async function chooseOfficePreviewSource(
  format: OfficeArtifactFormat
): Promise<{ sourceId: string; title: string } | undefined> {
  const files = await window.desktopApp.codex.pickLocalContext('filesAndFolders')
  if (!files.length) return undefined
  const file = files.find(
    (entry) => entry.kind === 'file' && officeArtifactFormat(entry.path) === format
  )
  if (file?.kind !== 'file' || !file.artifactPreviewToken) {
    throw new Error(`请选择一个 ${format.toUpperCase()} 文件。`)
  }
  const { sourceId } = await window.desktopApp.workspace.artifacts.registerAuthorizedLocalSource({
    version: ARTIFACT_PREVIEW_API_VERSION,
    capabilityToken: file.artifactPreviewToken
  })
  return { sourceId, title: file.label }
}
