export const runtimeBundleFormatVersion: 5
export const runtimeManifestRecovery: string
export const officeSkillNames: readonly string[]
export const documentSkillNames: readonly string[]
export const requiredPythonPackages: readonly string[]
export const officeWorkflowFile: string
export const officeFontConfigFile: string
export function assertRuntimeBundleManifest(
  input: unknown,
  options?: { allowSynthetic?: boolean }
): unknown
export function pythonPackageMetadataPath(entry: { name: string; version: string; path: string }): string
export function bundledSkillPathParts(path: string): {
  name: string
  relativePath: string
  isEntry: boolean
} | undefined
