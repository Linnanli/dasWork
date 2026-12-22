import { createHash } from 'node:crypto'
import { basename } from 'node:path'
import {
  conversationWindowTargetSchema,
  type ConversationWindowNavigation
} from '../../shared/codexIpcApi'

const linkPrefix = 'daswork://conversation/'
const maxLinkLength = linkPrefix.length + 128 + 1 + 64

export function launchLink(argv: readonly string[]): string | undefined {
  // Only the last protocol argument is relevant. Do not interpret options or embedded URLs.
  return argv.findLast((arg) => /^daswork:/i.test(arg))
}

/** A link is a locator, never a capability. Recheck ownership and existence on every use. */
export class ConversationLinks {
  constructor(
    private readonly profile: string,
    private readonly readThread: (threadId: string) => Promise<{ id: string }>
  ) {}

  private format(id: string): string {
    // No session token, file path, account identifier or stable cross-thread tag in the URL.
    const tag = createHash('sha256')
      .update(JSON.stringify([basename(this.profile), id]))
      .digest('hex')
    return linkPrefix + id + '/' + tag
  }

  async forTarget(input: unknown): Promise<string> {
    const { conversationId } = conversationWindowTargetSchema.parse(input)
    const thread = await this.readThread(conversationId).catch(() => undefined)
    if (thread?.id !== conversationId) throw new Error('会话已失效或当前账号无权访问。')
    return this.format(conversationId)
  }

  async resolve(link: string): Promise<ConversationWindowNavigation> {
    const unavailable = { kind: 'unavailable' } as const
    if (!link.startsWith(linkPrefix) || link.length > maxLinkLength) return unavailable
    const conversationId = link.slice(linkPrefix.length).split('/', 1)[0]
    const target = conversationWindowTargetSchema.safeParse({ conversationId })
    if (!target.success || this.format(target.data.conversationId) !== link) return unavailable
    const thread = await this.readThread(target.data.conversationId).catch(() => undefined)
    return thread?.id === target.data.conversationId
      ? { kind: 'open', ...target.data }
      : unavailable
  }
}

/** The latest pending link belongs to a single window, including a window still at login. */
export class PendingConversationLinks {
  private readonly links = new Map<number, string>()
  private startup?: string

  queue(link: string, owner?: number): void {
    const value = link.length <= maxLinkLength ? link : ''
    if (owner === undefined) this.startup = value
    else this.links.set(owner, value)
  }

  register(owner: number): void {
    if (this.startup !== undefined) this.links.set(owner, this.startup)
    this.startup = undefined
  }

  take(owner: number): string | undefined {
    const link = this.links.get(owner)
    this.links.delete(owner)
    return link
  }

  clear(): void {
    this.links.clear()
    this.startup = undefined
  }
}
