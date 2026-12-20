import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { McpServerStatus } from '@daswork/codex-app-server-client'
import { installedPluginServers } from '../pluginCenter/ManagedPluginPackages'
import type { NativePluginOrigin } from './NativePluginPages'

type Service = Pick<McpServerStatus, 'name' | 'pluginId'>
type Package = Awaited<ReturnType<typeof installedPluginServers>>

function digest(...values: unknown[]): string {
  return createHash('sha256').update(JSON.stringify(values)).digest('hex')
}

// Each account has several independent app-server processes. A reload cannot replace
// the config overrides already supplied to thread/start or thread/resume.
export class PluginPageSources {
  private revision = 0
  private readonly servers = new Map<string, number>()
  private readonly plugins = new Map<string, number>()

  constructor(private readonly home: string) {}

  invalidateServer(name: string): void {
    this.servers.set(name, ++this.revision)
  }

  invalidatePlugin(id: string): void {
    this.plugins.set(id, ++this.revision)
  }

  // Capture before config/read so an edit racing that read also invalidates the snapshot.
  capture(): PluginSourceSnapshot {
    const revision = this.revision
    return new PluginSourceSnapshot(
      this.home,
      ({ name, pluginId }) =>
        (this.servers.get(name) ?? 0) <= revision &&
        (!pluginId || (this.plugins.get(pluginId) ?? 0) <= revision)
    )
  }
}

export class PluginSourceSnapshot {
  private readonly packages = new Map<string, Promise<Package | undefined>>()
  private readonly loaded = new Map<string, Package>()

  constructor(
    private readonly home: string,
    readonly current: (service: Service) => boolean
  ) {}

  async prepare(service: Service): Promise<boolean> {
    if (!this.current(service)) return false
    const { pluginId, name } = service
    if (!pluginId) return true
    let pending = this.packages.get(pluginId)
    if (!pending) {
      pending = installedPluginServers(this.home, pluginId).catch(() => {
        console.warn('[plugin-pages] PACKAGE_POLICY_UNAVAILABLE')
        return undefined
      })
      this.packages.set(pluginId, pending)
    }
    const pkg = await pending
    if (!pkg || !pkg.servers.has(name) || !this.current(service)) return false
    this.loaded.set(pluginId, pkg)
    return true
  }

  declaration({ pluginId, name }: Service): Record<string, unknown> | undefined {
    return pluginId ? this.loaded.get(pluginId)?.servers.get(name) : undefined
  }

  extensions(service: Service): unknown {
    if (!service.pluginId || !this.current(service) || !this.declaration(service)) return undefined
    return this.loaded.get(service.pluginId)?.extensions
  }

  key(service: Service, cwd: string | undefined, settings: unknown): string {
    const { name, pluginId } = service
    const declaration = this.declaration(service)
    if (!this.current(service) || (pluginId ? !declaration : !settings))
      throw Error('PLUGIN_SOURCE_UNAVAILABLE')
    return digest(
      cwd,
      name,
      pluginId,
      pluginId && this.loaded.get(pluginId)?.installation,
      declaration,
      settings
    )
  }

  // Native history has a server name but no original command or endpoint. Bind
  // the successful call once, before publication. Never learn its origin on replay.
  private path(thread: string, turn: string, item: NativePluginOrigin): string {
    return join(this.home, 'daswork-page-sources', digest(thread), digest(turn, item.id, item.tool))
  }

  async record(thread: string, turn: string, item: NativePluginOrigin, key: string): Promise<void> {
    const path = this.path(thread, turn, item)
    await mkdir(dirname(path), { recursive: true, mode: 0o700 })
    try {
      await writeFile(path, key, { flag: 'wx', mode: 0o600 })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }

  async verify(thread: string, turn: string, item: NativePluginOrigin, key: string): Promise<void> {
    const previous = await readFile(this.path(thread, turn, item), 'utf8').catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code !== 'ENOENT') console.warn('[plugin-pages] ORIGIN_READ_UNAVAILABLE')
        return undefined
      }
    )
    if (previous !== key) throw Error('PLUGIN_SOURCE_UNAVAILABLE')
  }
}
