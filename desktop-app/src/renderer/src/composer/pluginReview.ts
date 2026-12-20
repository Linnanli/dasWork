import type { PageReference } from '../../../shared/pluginPages'

export function pullRequestUrl(href: string): string | undefined {
  const link = URL.parse(href)
  if (!link) return undefined
  const url =
    link.protocol === 'codex:' &&
    link.hostname === 'review' &&
    !link.username &&
    !link.password &&
    !link.port &&
    !link.pathname
      ? URL.parse(link.searchParams.get('pr') ?? '')
      : link
  if (!url || url.origin !== 'https://github.com' || url.username || url.password) return undefined
  const path = url.pathname.match(/^\/[\w.-]+\/[\w.-]+\/pull\/([1-9]\d*)\/?$/u)
  if (path && Number.isSafeInteger(Number(path[1])))
    return url.origin + url.pathname.replace(/\/$/u, '')
  return undefined
}

export async function openPluginReview(
  href: string,
  threadId: string,
  open: ((ref: PageReference, title: string) => void) | undefined
): Promise<boolean> {
  const url = pullRequestUrl(href)
  if (!url || !threadId || !open) return false
  try {
    const entries = await window.desktopApp.pluginPages?.list({ threadId })
    const review = entries?.find((entry) => entry.codeReview)
    if (!review) return false
    open({ kind: 'review', id: review.id, pullRequestUrl: url }, 'PR #' + url.split('/').at(-1))
    return true
  } catch {
    return false
  }
}
