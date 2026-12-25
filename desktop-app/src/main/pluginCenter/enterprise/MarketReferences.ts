import { join, resolve, sep } from 'node:path'
import type { Installation, Installations } from './Installations'

import { ENTERPRISE_MARKETPLACE as HUB } from '../../../shared/enterpriseMarketApi'
export { HUB }
export const pluginId = (name: string): string => name + '@' + HUB
export const isHubPlugin = (id: string): boolean => id.toLowerCase().endsWith('@' + HUB)

export type ReferenceInput = { type: string; path?: string }

function canonical(path: string): string {
  const normalized = resolve(path)
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

// A saved composer directive can outlive the catalog entry, its lease or
// the account that created it. Check it against this process's actual roots.
export function enterpriseReference(input: ReferenceInput): boolean {
  if (!input.path) return false
  if (input.type === 'mention') return isHubPlugin(input.path)
  if (input.type !== 'skill') return false
  const path = canonical(input.path).replaceAll('\\', '/').toLowerCase()
  return (
    path.includes('/' + HUB + '/skill-') ||
    path.includes('/' + HUB + '/item-') ||
    path.includes('/plugins/cache/' + HUB + '/')
  )
}

export class MarketReferences {
  private readonly pluginRoots = new Map<string, { root: string; item: Installation }>()
  readonly skills = new Map<string, Installation>()

  constructor(store: Installations, items: Installation[]) {
    for (const item of items) {
      if (item.type === 'PLUGIN' && item.packageVersion)
        this.pluginRoots.set(pluginId(item.name), {
          root: canonical(join(store.cache(item.name), item.packageVersion)) + sep,
          item
        })
      if (item.type === 'SKILL')
        this.skills.set(canonical(join(store.skillRoot(item.itemId), item.name, 'SKILL.md')), item)
    }
  }

  allowsPlugin(id: string): boolean {
    return !isHubPlugin(id) || this.pluginRoots.has(id)
  }

  allows(input: ReferenceInput): boolean {
    return !enterpriseReference(input) || this.resolve(input) !== undefined
  }

  resolve(input: ReferenceInput): Installation | undefined {
    if (!input.path) return
    if (input.type === 'mention')
      return this.pluginRoots.get(input.path.replace(/^plugin:\/\//u, ''))?.item
    const path = canonical(input.path)
    return this.skills.get(path) ?? this.pluginSkillOwner(path)
  }

  allowsPluginSkill(path: string, plugin?: string): boolean {
    return this.pluginSkillOwner(canonical(path), plugin) !== undefined
  }

  private pluginSkillOwner(file: string, plugin?: string): Installation | undefined {
    for (const [id, { root, item }] of this.pluginRoots)
      if ((!plugin || id === plugin) && file.startsWith(root)) return item
    return undefined
  }
}
