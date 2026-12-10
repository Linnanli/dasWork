import { CodexAppServerConnection, WebSocketTransport } from '@daswork/codex-app-server-client'
import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createConnection, type Socket } from 'node:net'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { Agent, WebSocket as NodeWebSocket } from 'undici'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import { codexPacketObserver, sanitizedCodexHostEnv } from './codexNativeConnection'

const LISTEN_HOST = '127.0.0.1'
const TRANSPORT_LOG_TARGET = 'codex_app_server_transport::transport::websocket'
const STARTUP_TIMEOUT = 15_000
const CONNECTION_TIMEOUT = 5_000

/** A single native process. The broker can replace its WebSocket, never this process. */
export class OwnedCodexAppServer {
  readonly connection = new CodexAppServerConnection({
    transportFactory: () =>
      new WebSocketTransport({
        openSocket: (signal) => this.connect(signal),
        onPacket: codexPacketObserver()
      })
  })

  private readonly token = randomBytes(32).toString('base64url')
  private readonly events = new EventEmitter<{ accepted: [port: number]; exit: [] }>()
  private child?: ChildProcess
  private started?: Promise<number>
  private exited?: Promise<void>
  private stopping?: Promise<void>
  private exitObserved = false

  constructor(private readonly launch: CodexAppServerLaunchOptions) {}

  get alive(): boolean {
    return Boolean(this.child && !this.exitObserved && !this.stopping)
  }

  onExit(listener: () => void): () => void {
    this.events.on('exit', listener)
    return () => this.events.off('exit', listener)
  }

  shutdown(): Promise<void> {
    this.stopping ??= Promise.resolve().then(async () => {
      if (!this.child || this.exitObserved) return
      if (process.platform === 'win32' && this.child.pid) {
        // Windows may start Codex via its command launcher. Terminate the owned tree.
        const systemRoot = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
        await new Promise<void>((resolve) => {
          execFile(
            join(systemRoot, 'System32', 'taskkill.exe'),
            ['/PID', String(this.child!.pid), '/T', '/F'],
            { windowsHide: true, timeout: 5_000 },
            () => resolve()
          )
        })
      }
      if (this.exitObserved) return
      this.child.kill()
      const force = setTimeout(() => this.child?.kill('SIGKILL'), 1500)
      try {
        await this.exited
      } finally {
        clearTimeout(force)
      }
    })
    return this.stopping
  }

  private start(): Promise<number> {
    if (this.stopping) return Promise.reject(new Error('native_process_closed'))
    this.started ??= new Promise<number>((resolve, reject) => {
      const args = [...this.launch.args]
      const listen = args.indexOf('--listen')
      if (listen < 0 || args[listen + 1] !== 'stdio://') {
        reject(new Error('native_process_launch_invalid'))
        return
      }
      args[listen + 1] = `ws://${LISTEN_HOST}:0`
      args.push(
        '--ws-auth',
        'capability-token',
        '--ws-token-sha256',
        createHash('sha256').update(this.token).digest('hex')
      )
      const child = spawn(this.launch.command, args, {
        cwd: this.launch.cwd,
        env: {
          ...sanitizedCodexHostEnv(this.launch.env),
          NO_COLOR: '1',
          LOG_FORMAT: 'json',
          RUST_LOG: `${TRANSPORT_LOG_TARGET}=info`
        },
        stdio: ['ignore', 'ignore', 'pipe'],
        shell: process.platform === 'win32' && this.launch.command === 'codex',
        windowsHide: true
      })
      this.child = child
      const deadline = setTimeout(
        () => reject(new Error('native_process_start_timeout')),
        STARTUP_TIMEOUT
      )
      this.exited = new Promise<void>((finish) => {
        const onExit = (): void => {
          if (this.exitObserved) return
          clearTimeout(deadline)
          this.exitObserved = true
          this.events.emit('exit')
          reject(new Error('native_process_exited'))
          finish()
        }
        child.once('exit', onExit)
        child.once('error', onExit)
      })
      let port: number | undefined
      createInterface({ input: child.stderr!, terminal: false }).on('line', (line) => {
        if (port === undefined) {
          const match = /^\s*listening on: ws:\/\/127\.0\.0\.1:(\d{1,5})\s*$/.exec(line)
          if (!match || Number(match[1]) === 0 || Number(match[1]) > 65535) return
          port = Number(match[1])
          clearTimeout(deadline)
          if (process.env.CODEX_ASP_DEBUG_PACKETS === '1')
            console.debug('[codex native listener]', JSON.stringify({ pid: child.pid, port }))
          resolve(port)
          return
        }
        const peer = acceptedLocalPeer(line)
        if (peer !== undefined) this.events.emit('accepted', peer)
      })
    })
    return this.started
  }

  private async connect(signal: AbortSignal): Promise<globalThis.WebSocket> {
    const port = await this.start()
    if (!this.alive || signal.aborted) throw new Error('native_process_closed')

    return new Promise<globalThis.WebSocket>((resolve, reject) => {
      let tcp: Socket | undefined
      let accepted = false
      let upgraded = false
      const agent = new Agent({
        connect: (_options, callback) => {
          const socket = createConnection({ host: LISTEN_HOST, port })
          tcp = socket
          const failConnection = (error: Error): void => callback(error, null)
          socket.once('error', failConnection)
          socket.once('connect', () => {
            socket.off('error', failConnection)
            if (signal.aborted || !this.alive) {
              socket.destroy()
              callback(new Error('native_process_closed'), null)
              return
            }
            callback(null, socket)
          })
        }
      })
      const ws = new NodeWebSocket(`ws://${LISTEN_HOST}:${port}`, {
        dispatcher: agent,
        headers: { Authorization: `Bearer ${this.token}` }
      })
      const cleanup = (): void => {
        clearTimeout(deadline)
        this.events.off('accepted', onAccepted)
        this.events.off('exit', onFailure)
        signal.removeEventListener('abort', onFailure)
        ws.removeEventListener('error', onFailure)
        ws.removeEventListener('open', onOpen)
      }
      const onFailure = (): void => {
        cleanup()
        tcp?.destroy()
        void agent.destroy().catch(() => undefined)
        reject(new Error('native_websocket_unavailable'))
      }
      const completeHandshake = (): void => {
        if (!accepted || !upgraded) return
        if (!this.alive || tcp?.destroyed || signal.aborted) {
          onFailure()
          return
        }
        cleanup()
        // Both implementations expose the same WHATWG WebSocket surface.
        resolve(ws as unknown as globalThis.WebSocket)
      }
      const onAccepted = (peerPort: number): void => {
        // The exact TCP peer must be observed through the original child's inherited
        // stderr before any RPC is written. A reused listener cannot produce this event.
        if (tcp?.localPort !== peerPort) return
        accepted = true
        completeHandshake()
      }
      const onOpen = (): void => {
        upgraded = true
        completeHandshake()
      }
      const deadline = setTimeout(onFailure, CONNECTION_TIMEOUT)
      this.events.on('accepted', onAccepted)
      this.events.once('exit', onFailure)
      signal.addEventListener('abort', onFailure, { once: true })
      ws.addEventListener('open', onOpen, { once: true })
      ws.addEventListener('error', onFailure, { once: true })
      ws.addEventListener('close', () => void agent.destroy().catch(() => undefined), {
        once: true
      })
    })
  }
}

function acceptedLocalPeer(line: string): number | undefined {
  if (!line.startsWith('{') || line.length > 1024) return
  try {
    const event = JSON.parse(line)
    if (
      event.target !== TRANSPORT_LOG_TARGET ||
      event.fields?.message !== 'websocket client connected' ||
      typeof event.fields.peer_addr !== 'string'
    )
      return
    const match = /^127\.0\.0\.1:(\d{1,5})$/.exec(event.fields.peer_addr)
    return match ? Number(match[1]) : undefined
  } catch {
    return undefined
  }
}
