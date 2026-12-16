import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import {
  browserRuleOrigin,
  browserSiteRulesSchema,
  type BrowserManage,
  type BrowserPermission,
  type BrowserSiteRules
} from '../../shared/browserWorkspaceApi'

type Update =
  | Extract<
      BrowserManage['command'],
      {
        action:
          | 'siteDefault'
          | 'siteException'
          | 'aiDefault'
          | 'aiException'
          | 'preference'
          | 'restricted'
      }
    >
  | { action: 'directory'; path?: string }
const storedRules = browserSiteRulesSchema.extend({
  directory: z.string().refine(isAbsolute).optional()
})

// One store per signed-in account, shared by its windows. Only user preferences
// survive restart. A page grant always belongs to the current document.
export class BrowserPermissionStore {
  private readonly path: string
  private rules?: BrowserSiteRules
  private folder?: string
  get directory(): string | undefined {
    return this.folder
  }
  get current(): BrowserSiteRules | undefined {
    return this.rules
  }
  private pending: Promise<void>
  constructor(root: string) {
    this.path = join(root, 'browser-permissions.json')
    this.pending = this.load()
  }
  private async load(): Promise<void> {
    try {
      const { directory, ...rules } = storedRules.parse(
        JSON.parse(await readFile(this.path, 'utf8'))
      )
      this.folder = directory
      this.rules = rules
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.rules = browserSiteRulesSchema.parse({
          defaults: { notifications: 'ask', geolocation: 'ask' },
          exceptions: []
        })
      } else console.warn('browser_permissions: load_failed')
    }
  }
  canAsk(origin: string, permission: BrowserPermission): boolean {
    const rules = this.rules
    if (!rules) return false
    const rule = rules.exceptions.find(
      (item) => item.origin === origin && item.permission === permission
    )
    return (rule?.decision ?? rules.defaults[permission]) === 'ask'
  }
  async read(): Promise<BrowserSiteRules | undefined> {
    await this.pending
    return this.rules
  }
  update(change: Update): Promise<void> {
    const commit = this.pending.then(async () => {
      if (!this.rules) throw new Error('站点权限设置不可用。')
      const next = structuredClone(this.rules)
      let directory = this.folder
      const ai = next.ai
      if (change.action === 'directory') directory = change.path
      else if (change.action === 'preference') Object.assign(next.preferences, change.patch)
      else if (change.action === 'restricted') {
        if (change.remove) ai.restricted = ai.restricted.filter((item) => item !== change.host)
        else if (!ai.restricted.includes(change.host)) ai.restricted.push(change.host)
      } else if (change.action === 'aiDefault') {
        ai.defaults[change.permission] = change.decision
        if (change.decision === 'allow')
          ai.exceptions = ai.exceptions.filter(
            (item) => item.permission !== change.permission || item.decision !== 'ask'
          )
      } else if (change.action === 'aiException') {
        const { permission, decision } = change
        const origin = browserRuleOrigin(change.origin)?.origin
        if (!origin) throw new Error('无效的网站来源。')
        if (decision === 'ask' && ai.defaults[permission] === 'allow')
          throw new Error('全局始终允许时无法单独询问。')
        ai.exceptions = ai.exceptions.filter(
          (item) => item.origin !== origin || item.permission !== permission
        )
        if (decision !== 'default') ai.exceptions.push({ permission, decision, origin })
      } else if (change.action === 'siteDefault') next.defaults[change.permission] = change.decision
      else {
        const { origin, permission, decision } = change
        next.exceptions = next.exceptions.filter(
          (item) => item.origin !== origin || item.permission !== permission
        )
        if (decision !== 'default') next.exceptions.push({ origin, permission, decision })
      }
      if (directory === this.folder && JSON.stringify(this.rules) === JSON.stringify(next)) return
      if (!storedRules.safeParse({ ...next, directory }).success)
        throw new Error('请先移除不再使用的站点例外。')
      const temp = this.path + '.' + randomUUID()
      try {
        await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
        await writeFile(temp, JSON.stringify({ ...next, directory }), { flag: 'wx', mode: 0o600 })
        await rename(temp, this.path)
      } catch {
        await unlink(temp).catch(() => undefined)
        throw new Error('无法保存站点权限设置。')
      }
      this.folder = directory
      this.rules = next
    })
    this.pending = commit.catch(() => undefined)
    return commit
  }
}
