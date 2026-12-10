import {
  CodexAppServerConnection,
  StdioTransport,
  type CodexPacketObserver
} from '@daswork/codex-app-server-client'

import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'

export type CodexNativeSharedConnection = {
  connection: CodexAppServerConnection
  transportFactory(
    context: Parameters<CodexAppServerConnection['createTransport']>[0]
  ): ReturnType<CodexAppServerConnection['createTransport']>
  shutdown(): Promise<void>
  getDiagnostics(): ReturnType<CodexAppServerConnection['getDiagnostics']>
}

/**
 * One host-scoped physical app-server connection. Feature clients receive
 * logical transports only; no renderer-facing code can create a transport.
 */
export function createCodexNativeSharedConnection(
  launch: CodexAppServerLaunchOptions
): CodexNativeSharedConnection {
  const connection = new CodexAppServerConnection({
    transportFactory: () =>
      new StdioTransport({
        command: launch.command,
        args: launch.args,
        cwd: launch.cwd,
        env: sanitizedCodexHostEnv(launch.env),
        onPacket: codexPacketObserver()
      }),
    idleTimeoutMs: 300_000
  })

  return {
    connection,
    transportFactory: (context: Parameters<typeof connection.createTransport>[0]) =>
      connection.createTransport(context),
    shutdown: () => connection.shutdown(),
    getDiagnostics: () => connection.getDiagnostics()
  }
}

export function codexPacketObserver(): CodexPacketObserver | undefined {
  if (process.env.CODEX_ASP_DEBUG_PACKETS !== '1') return
  return (packet) =>
    console.debug('[codex packet]', JSON.stringify(redactAppServerDebugPacket(packet)))
}

export function sanitizedCodexHostEnv(env: NodeJS.ProcessEnv | undefined): Record<string, string> {
  const result = Object.fromEntries(
    Object.entries(env ?? {}).filter(
      (entry): entry is [string, string] =>
        typeof entry[1] === 'string' &&
        entry[0] !== 'CODEX_CI' &&
        entry[0] !== 'CODEX_THREAD_ID' &&
        entry[0] !== 'CODEX_INTERNAL_ORIGINATOR_OVERRIDE'
    )
  )
  const appendLocalhost = (value: string | undefined): string => {
    const hosts = new Set(
      (value ?? '')
        .split(',')
        .map((host) => host.trim())
        .filter(Boolean)
    )
    for (const host of ['localhost', '127.0.0.1', '::1']) hosts.add(host)
    return [...hosts].join(',')
  }
  return {
    ...result,
    NO_PROXY: appendLocalhost(result.NO_PROXY ?? result.no_proxy),
    no_proxy: appendLocalhost(result.no_proxy ?? result.NO_PROXY)
  }
}

/**
 * Packet logging is diagnostic-only. It must remain useful for protocol event
 * assertions without ever copying provider credentials into desktop logs.
 */
export function redactAppServerDebugPacket(packet: unknown): unknown {
  if (Array.isArray(packet)) return packet.map(redactAppServerDebugPacket)
  if (typeof packet === 'string') return redactAppServerDebugText(packet)
  if (!packet || typeof packet !== 'object') return packet

  if (isDebugPacket(packet)) {
    return {
      ...packet,
      message: redactAppServerProtocolMessage(packet.message)
    }
  }
  if (isAppServerProtocolMessage(packet)) return redactAppServerProtocolMessage(packet)

  return redactAppServerDebugPayload(packet)
}

function redactAppServerProtocolMessage(message: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(message).map(([key, value]) => {
      if (key === 'method' || key === 'id' || key === 'jsonrpc') return [key, value]
      return [key, redactAppServerDebugPayload(value)]
    })
  )
}

function redactAppServerDebugPayload(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactAppServerDebugPayload)
  if (typeof value === 'string') return redactAppServerDebugText(value)
  if (!value || typeof value !== 'object') return value

  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [
      key,
      isSensitiveDebugPayloadKey(key) ? '[redacted]' : redactAppServerDebugPayload(entry)
    ])
  )
}

function isDebugPacket(
  value: object
): value is { direction: unknown; message: Record<string, unknown> } {
  const packet = value as Record<string, unknown>
  return typeof packet.direction === 'string' && isAppServerProtocolMessage(packet.message)
}

function isAppServerProtocolMessage(value: unknown): value is Record<string, unknown> {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    typeof (value as Record<string, unknown>).method === 'string'
  )
}

function isSensitiveDebugPayloadKey(key: string): boolean {
  const normalized = key.replace(/[-_\s]/gu, '').toLowerCase()
  return (
    normalized === 'headers' ||
    normalized.includes('authorization') ||
    normalized.includes('token') ||
    normalized.includes('secret') ||
    normalized.includes('credential') ||
    normalized.includes('password') ||
    normalized.includes('cookie') ||
    normalized.includes('providerheaders') ||
    (normalized.includes('api') && normalized.includes('key')) ||
    normalized === 'input' ||
    normalized === 'inputs' ||
    normalized === 'prompt' ||
    normalized === 'prompts' ||
    normalized === 'developerinstructions' ||
    normalized === 'instructions' ||
    normalized === 'arguments' ||
    normalized === 'args' ||
    normalized === 'content' ||
    normalized === 'contentitems' ||
    normalized === 'text' ||
    normalized === 'delta' ||
    normalized === 'message' ||
    normalized === 'command' ||
    normalized === 'commandline' ||
    normalized === 'patch' ||
    normalized === 'diff'
  )
}

function redactAppServerDebugText(value: string): string {
  const trimmed = value.trim()
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      return JSON.stringify(redactAppServerDebugPacket(JSON.parse(trimmed)))
    } catch {
      // Fall through to text redaction for a malformed structured payload.
    }
  }

  return value
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/giu, 'Bearer [redacted]')
    .replace(/\b(?:sk|rk|pk)-[A-Za-z0-9_-]{8,}\b/giu, '[redacted]')
    .replace(
      /(["']?(?:api[_-]?key|authorization|proxy[_-]?authorization|[a-z0-9_-]*token|[a-z0-9_-]*secret|credential|password|cookie|provider[_-]?headers?)["']?\s*[:=]\s*["']?)[^"',&\s;}]+/giu,
      '$1[redacted]'
    )
}
