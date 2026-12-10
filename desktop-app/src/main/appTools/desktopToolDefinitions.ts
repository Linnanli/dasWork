import type { CodexToolCallResult } from '@daswork/codex-app-server-client'

import {
  readThreadTerminalToolResult,
  type ThreadTerminalReader
} from '../terminal/readThreadTerminalTool'
import { PrimaryRuntimeUnavailableError } from '../primaryRuntime'
import type { DesktopToolHostId, DynamicAppToolDefinition } from './DynamicAppToolRegistry'

export type WorkspaceDependencies = object

export type WorkspaceDependencyDiagnostic = {
  status: 'ready' | 'missing' | 'broken' | 'unsupported' | 'installing' | 'checking' | 'failed'
  issues?: readonly {
    code?: string
    message: string
    path?: string
  }[]
  operationId?: string
  activeVersion?: string
  recovery?: string
}

export type WorkspaceDependencyLoader = {
  loadDependencies(): Promise<WorkspaceDependencies>
  diagnoseDependencies?(): Promise<WorkspaceDependencyDiagnostic>
}

const emptyObjectSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {}
} as const

const unavailable = (message: string): CodexToolCallResult => ({
  success: false,
  contentItems: [{ type: 'inputText', text: message }]
})

const success = (result: unknown): CodexToolCallResult => ({
  success: true,
  contentItems: [{ type: 'inputText', text: JSON.stringify(result) }]
})

const workspaceDependenciesSuccess = (result: WorkspaceDependencies): CodexToolCallResult => ({
  success: true,
  contentItems: [
    {
      type: 'inputText',
      text:
        typeof result === 'object' &&
        result !== null &&
        typeof (result as { text?: unknown }).text === 'string'
          ? (result as { text: string }).text
          : JSON.stringify(result)
    }
  ]
})

export function createReadThreadTerminalTool(
  readThreadTerminal: ThreadTerminalReader | undefined
): DynamicAppToolDefinition {
  return {
    namespace: 'daswork_app',
    name: 'read_thread_terminal',
    description: 'Read the sanitized output and state of the current task terminal.',
    inputSchema: emptyObjectSchema,
    exposure: { native: true, pipe: true },
    async availability(context) {
      if (context.hostId !== 'local')
        return { state: 'unavailable', reason: 'This desktop tool only supports the local host.' }
      return readThreadTerminal
        ? { state: 'available' }
        : { state: 'unavailable', reason: 'This desktop tool is unavailable.' }
    },
    async execute(context, argumentsValue) {
      if (!readThreadTerminal) return unavailable('This desktop tool is unavailable.')
      if (!isEmptyObject(argumentsValue))
        return unavailable('read_thread_terminal does not accept parameters.')
      if (context.signal.aborted) return unavailable('Dynamic tool call was cancelled.')
      return success(await readThreadTerminalToolResult(readThreadTerminal, context.threadId))
    }
  }
}

export function createLoadWorkspaceDependenciesTool(
  runtime: WorkspaceDependencyLoader | undefined,
  loaderEligible: (hostId: DesktopToolHostId) => Promise<boolean> = async () => true
): DynamicAppToolDefinition {
  return {
    namespace: 'daswork_app',
    name: 'load_workspace_dependencies',
    description: 'Load the verified local workspace runtime paths and bundled libraries.',
    inputSchema: emptyObjectSchema,
    exposure: { native: true, pipe: true },
    async availability(context) {
      if (context.hostId !== 'local')
        return {
          state: 'unavailable',
          reason: 'Workspace dependencies are only available on the local host.'
        }
      if (!runtime)
        return { state: 'unavailable', reason: 'Workspace dependencies are unavailable.' }
      if (!(context.workspaceDependenciesEnabled ?? (await loaderEligible(context.hostId)))) {
        return {
          state: 'unavailable',
          reason: 'Workspace dependencies are not enabled for this host.'
        }
      }
      return { state: 'available' }
    },
    async execute(context, argumentsValue) {
      if (!runtime) return unavailable('Workspace dependencies are unavailable.')
      if (!isEmptyObject(argumentsValue))
        return unavailable('load_workspace_dependencies does not accept parameters.')
      if (context.hostId !== 'local')
        return unavailable('Workspace dependencies are only available on the local host.')
      if (context.signal.aborted) return unavailable('Dynamic tool call was cancelled.')
      try {
        const dependencies = await runtime.loadDependencies()
        if (context.signal.aborted) return unavailable('Dynamic tool call was cancelled.')
        return workspaceDependenciesSuccess(dependencies)
      } catch (error) {
        return unavailable(unavailableRuntimeResult(error))
      }
    }
  }
}

function unavailableRuntimeResult(error: unknown): string {
  const failure = error instanceof PrimaryRuntimeUnavailableError ? error : undefined
  const status = failure?.status ?? 'failed'
  return JSON.stringify({
    status,
    ...(failure?.operationId ? { operationId: failure.operationId } : {}),
    issues: (failure?.issues ?? []).map(({ code }) => ({ code })),
    recovery:
      status === 'unsupported'
        ? 'This host does not support the Primary Runtime.'
        : status === 'installing'
          ? 'Wait for Primary Runtime installation to finish, then call this tool again.'
          : 'Install or repair the Primary Runtime from Plugins & Skills, then call this tool again.'
  })
}

function isEmptyObject(value: unknown): boolean {
  return (
    value === undefined ||
    (value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value) &&
      Object.keys(value).length === 0)
  )
}
