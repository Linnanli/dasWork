import { isBrowserWorkspaceUrl } from '../../../../../shared/browserWorkspaceApi'

export function normalizeBrowserUrl(input: string): string | undefined {
  const value = input.trim()
  if (!value) return undefined
  const url = value.includes('://') ? value : `https://${value}`
  return isBrowserWorkspaceUrl(url) && url.length <= 32_768 ? url : undefined
}
