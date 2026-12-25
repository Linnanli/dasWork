import { randomUUID } from 'node:crypto'
import {
  marketListInput,
  marketListResult,
  marketDetailInput,
  marketDetailResult,
  marketActionInput,
  marketActionResult
} from '../shared/enterpriseMarketApi'

import {
  pluginCenterChangeMarketplaceRequestSchema,
  pluginCenterTrustPluginHooksRequestSchema,
  pluginCenterAddMarketplaceRequestSchema,
  pluginCenterAddMarketplaceResultSchema,
  pluginCenterGetAppToolsRequestSchema,
  pluginCenterGetAppToolsResultSchema,
  pluginCenterGetPluginDetailRequestSchema,
  pluginCenterGetPluginDetailResultSchema,
  pluginCenterGetRecommendedSkillsRequestSchema,
  pluginCenterGetRecommendedSkillsResultSchema,
  pluginCenterGetSkillContentsRequestSchema,
  pluginCenterGetSkillContentsResultSchema,
  pluginCenterInstalledPluginsRequestSchema,
  pluginCenterInstalledPluginsResultSchema,
  pluginCenterInstallLocalPluginRequestSchema,
  pluginCenterInstallPluginRequestSchema,
  pluginCenterInstallRecommendedSkillRequestSchema,
  pluginCenterMutationResultSchema,
  pluginCenterRemoveMcpServerRequestSchema,
  pluginCenterSetAppEnabledRequestSchema,
  pluginCenterManageConnectorRequestSchema,
  pluginCenterLoginMcpServerRequestSchema,
  pluginCenterSetMcpServerEnabledRequestSchema,
  pluginCenterSetPluginEnabledRequestSchema,
  pluginCenterSetSkillEnabledRequestSchema,
  pluginCenterSnapshotRequestSchema,
  pluginCenterSnapshotResultSchema,
  pluginCenterUninstallPluginRequestSchema,
  pluginCenterUninstallSkillRequestSchema,
  pluginCenterUpsertMcpServerRequestSchema,
  pluginCenterIpcCancelRequestSchema,
  pluginCenterIpcChannels,
  pluginCenterIpcEvents,
  pluginCenterPrimaryRuntimeRequestSchema,
  pluginCenterPrimaryRuntimeResultSchema,
  parsePluginCenterIpcRequestEnvelope,
  type DesktopPluginCenterApi,
  type PluginCenterMutationResult,
  type PluginCenterRequestOptions
} from '../shared/pluginCenterApi'

type Invoke = (channel: string, payload: unknown) => Promise<unknown>
type Send = (channel: string, payload: unknown) => void
type Subscribe = (
  channel: string,
  listener: (_event: unknown, payload: unknown) => void
) => () => void

/** Exposes only fixed product actions, with validation on both IPC boundaries. */
export function createPluginCenterBridge(
  invoke: Invoke,
  send: Send = () => undefined,
  subscribe: Subscribe = () => () => undefined
): DesktopPluginCenterApi {
  return {
    subscribeEnterpriseChanges: (listener) =>
      subscribe(pluginCenterIpcEvents.enterpriseChanged, () => listener()),
    listEnterpriseMarket: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.listEnterpriseMarket,
        marketListInput,
        marketListResult,
        input,
        options
      ),
    getEnterpriseDetail: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getEnterpriseDetail,
        marketDetailInput,
        marketDetailResult,
        input,
        options
      ),
    changeEnterpriseItem: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.changeEnterpriseItem,
        marketActionInput,
        marketActionResult,
        input,
        options,
        { cancellable: false }
      ),
    cancelRequest: (requestId) => {
      send(
        pluginCenterIpcChannels.cancelRequest,
        pluginCenterIpcCancelRequestSchema.parse({ requestId }, { jitless: true })
      )
    },
    subscribePrimaryRuntimeStatus: (listener) =>
      subscribe(pluginCenterIpcEvents.primaryRuntimeStatus, (_event, payload) => {
        try {
          listener(pluginCenterPrimaryRuntimeResultSchema.parse(payload, { jitless: true }).runtime)
        } catch {
          // Ignore malformed Main events; the next explicit status read remains safe.
        }
      }),
    getSnapshot: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getSnapshot,
        pluginCenterSnapshotRequestSchema,
        pluginCenterSnapshotResultSchema,
        input,
        options
      ),
    getPrimaryRuntimeStatus: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getPrimaryRuntimeStatus,
        pluginCenterPrimaryRuntimeRequestSchema,
        pluginCenterPrimaryRuntimeResultSchema,
        input,
        options
      ),
    installOrRepairPrimaryRuntime: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.installOrRepairPrimaryRuntime,
        pluginCenterPrimaryRuntimeRequestSchema,
        pluginCenterPrimaryRuntimeResultSchema,
        input,
        options,
        { cancellable: false }
      ),
    runPrimaryRuntimeUpdate: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.runPrimaryRuntimeUpdate,
        pluginCenterPrimaryRuntimeRequestSchema,
        pluginCenterPrimaryRuntimeResultSchema,
        input,
        options,
        { cancellable: false }
      ),
    cancelPrimaryRuntime: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.cancelPrimaryRuntime,
        pluginCenterPrimaryRuntimeRequestSchema,
        pluginCenterPrimaryRuntimeResultSchema,
        input,
        options,
        { cancellable: false }
      ),
    getInstalledPlugins: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getInstalledPlugins,
        pluginCenterInstalledPluginsRequestSchema,
        pluginCenterInstalledPluginsResultSchema,
        input,
        options
      ),
    getPluginDetail: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getPluginDetail,
        pluginCenterGetPluginDetailRequestSchema,
        pluginCenterGetPluginDetailResultSchema,
        input,
        options
      ),
    getAppTools: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getAppTools,
        pluginCenterGetAppToolsRequestSchema,
        pluginCenterGetAppToolsResultSchema,
        input,
        options
      ),
    getSkillContents: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getSkillContents,
        pluginCenterGetSkillContentsRequestSchema,
        pluginCenterGetSkillContentsResultSchema,
        input,
        options
      ),
    getRecommendedSkills: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.getRecommendedSkills,
        pluginCenterGetRecommendedSkillsRequestSchema,
        pluginCenterGetRecommendedSkillsResultSchema,
        input,
        options
      ),
    changeMarketplace: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.changeMarketplace,
        pluginCenterChangeMarketplaceRequestSchema,
        input,
        options
      ),
    trustPluginHooks: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.trustPluginHooks,
        pluginCenterTrustPluginHooksRequestSchema,
        input,
        options
      ),
    addMarketplace: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.addMarketplace,
        pluginCenterAddMarketplaceRequestSchema,
        pluginCenterAddMarketplaceResultSchema,
        input,
        options,
        { cancellable: false }
      ),
    installPlugin: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.installPlugin,
        pluginCenterInstallPluginRequestSchema,
        input,
        options
      ),
    installLocalPlugin: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.installLocalPlugin,
        pluginCenterInstallLocalPluginRequestSchema,
        input,
        options
      ),
    installRecommendedSkill: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.installRecommendedSkill,
        pluginCenterInstallRecommendedSkillRequestSchema,
        input,
        options
      ),
    uninstallPlugin: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.uninstallPlugin,
        pluginCenterUninstallPluginRequestSchema,
        input,
        options
      ),
    uninstallSkill: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.uninstallSkill,
        pluginCenterUninstallSkillRequestSchema,
        input,
        options
      ),
    setPluginEnabled: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.setPluginEnabled,
        pluginCenterSetPluginEnabledRequestSchema,
        input,
        options
      ),
    setSkillEnabled: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.setSkillEnabled,
        pluginCenterSetSkillEnabledRequestSchema,
        input,
        options
      ),
    setAppEnabled: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.setAppEnabled,
        pluginCenterSetAppEnabledRequestSchema,
        input,
        options
      ),
    manageConnector: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.manageConnector,
        pluginCenterManageConnectorRequestSchema,
        pluginCenterMutationResultSchema,
        input,
        options
      ),
    loginMcpServer: (input, options) =>
      request(
        invoke,
        send,
        pluginCenterIpcChannels.loginMcpServer,
        pluginCenterLoginMcpServerRequestSchema,
        pluginCenterMutationResultSchema,
        input,
        options
      ),
    setMcpServerEnabled: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.setMcpServerEnabled,
        pluginCenterSetMcpServerEnabledRequestSchema,
        input,
        options
      ),
    upsertMcpServer: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.upsertMcpServer,
        pluginCenterUpsertMcpServerRequestSchema,
        input,
        options
      ),
    removeMcpServer: (input, options) =>
      mutation(
        invoke,
        send,
        pluginCenterIpcChannels.removeMcpServer,
        pluginCenterRemoveMcpServerRequestSchema,
        input,
        options
      )
  }
}

function mutation<T>(
  invoke: Invoke,
  send: Send,
  channel: string,
  schema: { parse(value: unknown, options?: { jitless: boolean }): T },
  input: T,
  options?: PluginCenterRequestOptions
): Promise<PluginCenterMutationResult> {
  return request(invoke, send, channel, schema, pluginCenterMutationResultSchema, input, options, {
    cancellable: false
  })
}

async function request<TInput, TResult>(
  invoke: Invoke,
  send: Send,
  channel: string,
  requestSchema: { parse(value: unknown, options?: { jitless: boolean }): TInput },
  resultSchema: { parse(value: unknown, options?: { jitless: boolean }): TResult },
  input: TInput,
  options?: PluginCenterRequestOptions,
  lifecycle: { cancellable: boolean } = { cancellable: true }
): Promise<TResult> {
  const payload = requestSchema.parse(input, { jitless: true })
  const requestId = options?.requestId ?? randomUUID()
  const envelope = parsePluginCenterIpcRequestEnvelope({ requestId, payload }, requestSchema, {
    jitless: true
  })
  const signal = abortSignalFrom(options?.signal)
  if (signal?.aborted) {
    throw new Error('Plugin Center request was cancelled')
  }
  let cancelSent = false
  const sendCancel = (): void => {
    if (cancelSent) return
    cancelSent = true
    send(pluginCenterIpcChannels.cancelRequest, { requestId })
  }

  if (lifecycle.cancellable) {
    signal?.addEventListener('abort', sendCancel, { once: true })
  }

  try {
    const result = await invoke(channel, envelope)
    return resultSchema.parse(result, { jitless: true })
  } finally {
    if (lifecycle.cancellable) {
      signal?.removeEventListener('abort', sendCancel)
    }
  }
}

function abortSignalFrom(value: unknown): AbortSignal | undefined {
  if (
    value === null ||
    typeof value !== 'object' ||
    typeof (value as Partial<AbortSignal>).aborted !== 'boolean' ||
    typeof (value as Partial<AbortSignal>).addEventListener !== 'function' ||
    typeof (value as Partial<AbortSignal>).removeEventListener !== 'function'
  ) {
    return undefined
  }
  return value as AbortSignal
}
