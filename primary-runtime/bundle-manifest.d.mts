export const runtimeBundleFormatVersion: 4
export const runtimeManifestRecovery: string
export function assertRuntimeBundleManifest(
  input: unknown,
  options?: { allowSynthetic?: boolean }
): unknown
export function pythonPackageMetadataPath(entry: { name: string; version: string; path: string }): string
