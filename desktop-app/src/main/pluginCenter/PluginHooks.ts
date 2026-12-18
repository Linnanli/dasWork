import { createHash } from 'node:crypto'
import type { HookMetadata } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/HookMetadata'
import type { PluginCenterPluginDetail } from '../../shared/pluginCenterApi'
import type { PluginCenterProvider } from './PluginCenterService'

type PluginHook = NonNullable<PluginCenterPluginDetail['hooks']>[number]

/** Only Main sees native keys (which can contain absolute paths) and command arguments. */
export async function readPluginHooks(
  provider: PluginCenterProvider,
  cwd: string | undefined,
  pluginId: string,
  signal?: AbortSignal
): Promise<{ metadata: HookMetadata; summary: PluginHook }[]> {
  if (!provider.listPluginHooks) throw new Error('Plugin hooks unavailable')
  const { data } = await provider.listPluginHooks(cwd ? { cwds: [cwd] } : {}, { signal })
  return data
    .flatMap((entry) => entry.hooks)
    .flatMap((metadata) => {
      if (
        metadata.source !== 'plugin' ||
        metadata.pluginId !== pluginId ||
        !metadata.key ||
        !metadata.currentHash
      )
        return []
      const id = createHash('sha256')
        .update(JSON.stringify([pluginId, metadata.key, metadata.currentHash]))
        .digest('hex')
      const summary: PluginHook = {
        id,
        event: metadata.eventName,
        handler: metadata.handlerType,
        enabled: metadata.enabled,
        trust: metadata.isManaged ? 'managed' : metadata.trustStatus
      }
      return [{ metadata, summary }]
    })
}
