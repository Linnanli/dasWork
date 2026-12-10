export const runtimeBundleFormatVersion: 4
export const runtimeManifestRecovery: string
export const officeSkillNames: readonly string[]
export const requiredPythonPackages: readonly string[]
export const officeWorkflowFile: string
export const officeFontConfigFile: string
export function assertRuntimeBundleManifest(
  input: unknown,
  options?: { allowSynthetic?: boolean }
): unknown
export function pythonPackageMetadataPath(entry: { name: string; version: string; path: string }): string
