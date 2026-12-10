import type { ThreadTerminalReader } from '../terminal/readThreadTerminalTool'
import type { CodexToolCallResult } from '@daswork/codex-app-server-client'
import { isDeepStrictEqual } from 'node:util'
import type { DesktopThreadConfig } from './DesktopThreadConfigSource'
import {
  DynamicAppToolRegistry,
  type DesktopToolContext,
  type DynamicToolCall,
  type NativeDynamicToolSpec
} from './DynamicAppToolRegistry'
import {
  createLoadWorkspaceDependenciesTool,
  createReadThreadTerminalTool,
  type WorkspaceDependencyDiagnostic,
  type WorkspaceDependencyLoader
} from './desktopToolDefinitions'
import { PrimaryRuntimeCapabilityPolicy, type PrimaryRuntimeDiagnostic } from '../primaryRuntime'
import { NativeDiagnosticTools } from './NativeDiagnosticTools'

export type DesktopCapabilityState = 'ready' | 'degraded' | 'unavailable'

export type DesktopCapabilitySnapshot = {
  revision: string
  /** Main-only Runtime state revision observed while creating this thread. */
  primaryRuntimeStateRevision: string
  hostId: 'local'
  dynamicTools: readonly NativeDynamicToolSpec[]
  availableToolNames: readonly string[]
  threadConfig?: DesktopThreadConfig
  nativeTools: DesktopCapabilityState
  primaryRuntime:
    | 'ready'
    | 'missing'
    | 'broken'
    | 'unsupported'
    | 'checking'
    | 'installing'
    | 'failed'
  dasWorkAppMcp: DesktopCapabilityState
  bundledPlugins: DesktopCapabilityState
  /** Runtime instructions are enabled once the active package Skill is synchronized. */
  workspaceInstructionsEnabled: boolean
  /** Presentation preview is enabled once the Runtime files are ready. */
  presentationsEligible: boolean
  degraded: boolean
}

/** Coordinates per-thread host-tool snapshots without exposing runtime state to renderer code. */
export class DesktopHostCapabilityRuntime {
  readonly registry: DynamicAppToolRegistry
  readonly nativeDiagnostics: NativeDiagnosticTools
  private revision = 0
  private readonly workspaceDependencies: WorkspaceDependencyLoader | undefined
  private dasWorkAppMcp: DesktopCapabilityState = 'unavailable'
  private dasWorkAppMcpThreadConfig: DesktopThreadConfig | undefined
  private bundledPlugins: DesktopCapabilityState = 'unavailable'
  private readonly primaryRuntimeCapabilities: PrimaryRuntimeCapabilityPolicy

  constructor(options: {
    readThreadTerminal?: ThreadTerminalReader
    workspaceDependencies?: WorkspaceDependencyLoader
    primaryRuntimeCapabilities?: PrimaryRuntimeCapabilityPolicy
  }) {
    this.workspaceDependencies = options.workspaceDependencies
    this.primaryRuntimeCapabilities =
      options.primaryRuntimeCapabilities ??
      new PrimaryRuntimeCapabilityPolicy(Boolean(options.workspaceDependencies))
    this.registry = new DynamicAppToolRegistry()
    this.nativeDiagnostics = NativeDiagnosticTools.forRegistry(this.registry)
    this.registry.register(createReadThreadTerminalTool(options.readThreadTerminal))
    this.registry.register(
      createLoadWorkspaceDependenciesTool(options.workspaceDependencies, (hostId) =>
        this.primaryRuntimeCapabilities.loaderEligible(hostId)
      )
    )
  }

  async snapshot(
    context: DesktopToolContext = { hostId: 'local' }
  ): Promise<DesktopCapabilitySnapshot> {
    let runtimeStatus: WorkspaceDependencyDiagnostic | undefined
    let diagnosticFailed = false
    try {
      runtimeStatus = await this.workspaceDependencies?.diagnoseDependencies?.()
    } catch {
      // Runtime recovery can fail independently of a normal chat. Close its
      // capabilities for this snapshot while retaining unrelated host tools.
      runtimeStatus = { status: 'broken' }
      diagnosticFailed = true
    }
    const runtimeCapabilities = await this.primaryRuntimeCapabilities.snapshot({
      hostId: context.hostId
    })
    const snapshotContext = {
      ...context,
      ...(runtimeStatus ? { primaryRuntimeStatus: runtimeStatus.status } : {}),
      workspaceDependenciesEnabled: runtimeCapabilities.loaderPublished
    }
    const dynamicTools = await this.registry.nativeProjection(snapshotContext)
    const availableToolNames = await this.registry.availableToolNames(snapshotContext)
    const primaryRuntime =
      runtimeStatus?.status ??
      (availableToolNames.includes('load_workspace_dependencies') ? 'ready' : 'missing')
    const degraded =
      this.dasWorkAppMcp !== 'ready' ||
      this.bundledPlugins !== 'ready' ||
      primaryRuntime !== 'ready' ||
      dynamicTools.length === 0
    return {
      revision: `desktop-capabilities-${this.revision}`,
      primaryRuntimeStateRevision: runtimeCapabilities.revision,
      hostId: 'local',
      dynamicTools,
      availableToolNames,
      ...(this.dasWorkAppMcpThreadConfig
        ? { threadConfig: structuredClone(this.dasWorkAppMcpThreadConfig) }
        : {}),
      nativeTools: dynamicTools.length === 0 ? 'unavailable' : degraded ? 'degraded' : 'ready',
      primaryRuntime,
      dasWorkAppMcp: this.dasWorkAppMcp,
      bundledPlugins: this.bundledPlugins,
      workspaceInstructionsEnabled:
        runtimeCapabilities.workspaceInstructionsEnabled && !diagnosticFailed,
      presentationsEligible: primaryRuntime === 'ready',
      degraded
    }
  }

  /** Refreshes observed Runtime/plugin state after catalog synchronization. */
  updatePrimaryRuntimeState(input: {
    diagnostic: PrimaryRuntimeDiagnostic
    runtimePluginsSynchronized: boolean
  }): void {
    this.primaryRuntimeCapabilities.update(input)
    this.refresh()
  }

  invalidateRuntimeSkillReadiness(): void {
    this.primaryRuntimeCapabilities.invalidateSkillReadiness()
    this.refresh()
  }

  async dispatch(call: DynamicToolCall, signal?: AbortSignal): Promise<CodexToolCallResult> {
    return this.registry.dispatch(call, signal)
  }

  refresh(): void {
    this.revision += 1
  }

  setDasWorkAppMcp(input: {
    status: DesktopCapabilityState
    threadConfig?: DesktopThreadConfig
  }): void {
    if (input.status === 'ready' && !input.threadConfig) {
      throw new Error('Ready Codex App MCP capability requires a thread configuration.')
    }
    const threadConfig = input.status === 'ready' ? structuredClone(input.threadConfig) : undefined
    if (
      this.dasWorkAppMcp === input.status &&
      isDeepStrictEqual(this.dasWorkAppMcpThreadConfig, threadConfig)
    ) {
      return
    }
    this.dasWorkAppMcp = input.status
    this.dasWorkAppMcpThreadConfig = threadConfig
    this.refresh()
  }

  setBundledPluginsStatus(status: DesktopCapabilityState): void {
    if (this.bundledPlugins === status) return
    this.bundledPlugins = status
    this.refresh()
  }
}
