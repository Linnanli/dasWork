import { CodexAppServerConnection, WebSocketTransport } from '@daswork/codex-app-server-client'
import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { createConnection, type Socket } from 'node:net'
import { Agent, WebSocket as NodeWebSocket } from 'undici'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'
import type { CodexAppServerSupervisor } from './CodexAppServerSupervisor'
import { codexPacketObserver, sanitizedCodexHostEnv } from './codexNativeConnection'

const LISTEN_HOST = '127.0.0.1'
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
  private native?: ReturnType<CodexAppServerSupervisor['start']>
  private started?: Promise<number>
  private stopping?: Promise<void>
  private exitObserved = false

  constructor(
    private readonly launch: CodexAppServerLaunchOptions,
    private readonly supervisor: CodexAppServerSupervisor
  ) {}

  get alive(): boolean {
    return Boolean(this.native && !this.exitObserved && !this.stopping)
  }

  onExit(listener: () => void): () => void {
    this.events.on('exit', listener)
    return () => this.events.off('exit', listener)
  }

  shutdown(): Promise<void> {
    this.stopping ??= this.native?.stop() ?? Promise.resolve()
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
      const deadline = setTimeout(
        () => reject(new Error('native_process_start_timeout')),
        STARTUP_TIMEOUT
      )
      let listening = false
      try {
        this.native = this.supervisor.start(
          { ...this.launch, args, env: sanitizedCodexHostEnv(this.launch.env) },
          (event) => {
            if (event.type === 'exited') {
              clearTimeout(deadline)
              this.exitObserved = true
              this.events.emit('exit')
              reject(new Error('native_process_exited'))
            } else if (event.type === 'listening' && !listening) {
              if (!event.pid || event.port < 1 || event.port > 65535) return
              listening = true
              clearTimeout(deadline)
              if (process.env.CODEX_ASP_DEBUG_PACKETS === '1')
                console.debug(
                  '[codex native listener]',
                  JSON.stringify({ pid: event.pid, port: event.port })
                )
              resolve(event.port)
            } else if (event.type === 'accepted' && listening) {
              this.events.emit('accepted', event.port)
            }
          }
        )
      } catch (error) {
        clearTimeout(deadline)
        reject(error)
      }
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
