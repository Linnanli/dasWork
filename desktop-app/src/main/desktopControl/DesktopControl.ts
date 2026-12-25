import { randomUUID } from 'node:crypto'
import { credentials, Metadata, type ClientDuplexStream } from '@grpc/grpc-js'
import { normalizeEnterpriseSiteUrl } from '../auth/desktopSiteConnection.mjs'
import type { PrivateSession } from '../auth/SessionStore'
import {
  DesktopControlClient,
  type ClientFrame,
  type Decision,
  type Disable,
  type Installation,
  type Result,
  type ServerFrame
} from './generated/desktop_control'

// The deadline is process-local monotonic time, never a server or wall-clock timestamp.
export type PolicyReply = { decisions: Decision[]; validUntil: number }
export interface ControlTransport {
  check(items: Installation[]): Promise<PolicyReply>
  report(result: Result): void
}
interface Events {
  reconcile(): void
  invalidate(itemId: string): void
  disable(event: Disable): void
}
type Request = {
  resolve: (reply: PolicyReply) => void
  reject: (error: Error) => void
  ids: Set<string>
  deadline: NodeJS.Timeout
  validUntil: number
}
const unavailable = (): Error => new Error('企业插件管理通道暂不可用，请稍后重试')
const receiptTTL = 24 * 60 * 60 * 1000

// A stream belongs to exactly one authenticated workbench. No metadata,
// receipts or outstanding promises survive an account switch.
export class DesktopControl implements ControlTransport {
  private client?: DesktopControlClient
  private stream?: ClientDuplexStream<ClientFrame, ServerFrame>
  private retry?: NodeJS.Timeout
  private heartbeat?: NodeJS.Timeout
  private watchdog?: NodeJS.Timeout
  private pulse?: { generation: string; sent: number; confirmed: number }
  private interval = 1000
  private leaseMs = 0
  private readonly requests = new Map<string, Request>()
  private readonly pending = new Map<string, { result: Result; expires: number }>()
  constructor(
    private readonly options: {
      session: PrivateSession
      allowLoopback: boolean
      version: string
      signal: AbortSignal
    },
    private readonly events: Events
  ) {}

  start(): void {
    if (this.options.signal.aborted || this.client || this.retry) return
    this.options.signal.addEventListener(
      'abort',
      () => {
        this.close()
        this.pending.clear()
      },
      { once: true }
    )
    this.connect()
  }

  resume(): void {
    this.close()
    this.connect()
  }

  private connect(): void {
    const { session, allowLoopback, signal, version } = this.options
    if (
      signal.aborted ||
      session.purpose !== 'NORMAL' ||
      Date.parse(session.expiresAt) <= Date.now()
    )
      return
    try {
      const site = new URL(normalizeEnterpriseSiteUrl(session.baseUrl, allowLoopback))
      const tls = site.protocol === 'https:'
      const address = site.hostname + ':' + (site.port || (tls ? '443' : '80'))
      this.client = new DesktopControlClient(
        address,
        tls ? credentials.createSsl() : credentials.createInsecure(),
        {
          'grpc.max_receive_message_length': 128 * 1024,
          'grpc.max_send_message_length': 128 * 1024,
          'grpc.enable_retries': 0
        }
      )
      const metadata = new Metadata()
      metadata.set('authorization', 'Bearer ' + session.token)
      const stream = this.client.connect(metadata)
      this.stream = stream
      const disconnected = (): void => {
        if (this.stream === stream) this.reconnect()
      }
      stream.on('data', (frame: ServerFrame) => {
        if (stream !== this.stream) return
        try {
          this.receive(frame)
        } catch {
          disconnected()
        }
      })
      stream.on('error', disconnected)
      stream.once('end', disconnected)
      stream.once('close', disconnected)
      this.watchdog = setTimeout(disconnected, 10_000)
      this.send({ $case: 'hello', value: { version, capabilities: ['market.disable.v1'] } })
    } catch {
      this.reconnect()
    }
  }

  private close(): void {
    const stream = this.stream
    this.stream = undefined
    this.leaseMs = 0
    clearTimeout(this.retry)
    this.retry = undefined
    clearTimeout(this.watchdog)
    this.pulse = undefined
    clearInterval(this.heartbeat)
    for (const request of this.requests.values()) {
      clearTimeout(request.deadline)
      request.reject(unavailable())
    }
    this.requests.clear()
    stream?.cancel()
    this.client?.close()
    this.client = undefined
  }

  private reconnect(): void {
    this.close()
    if (this.options.signal.aborted) return
    this.retry = setTimeout(() => this.connect(), this.interval * (0.75 + Math.random() * 0.5))
    this.retry.unref()
    this.interval = Math.min(30_000, this.interval * 2)
  }

  private send(body: ClientFrame['body']): void {
    if (!this.stream) return
    try {
      if (this.stream.writableLength >= 256) throw unavailable()
      this.stream.write({ body })
    } catch {
      this.reconnect()
    }
  }

  async check(items: Installation[]): Promise<PolicyReply> {
    if (!this.leaseMs || !items.length || items.length > 256 || this.requests.size >= 32)
      throw unavailable()
    const ids = new Set(items.map((item) => item.itemId))
    if (ids.size !== items.length) throw unavailable()
    const requestId = randomUUID()
    // The clock starts at dispatch, so upstream latency cannot extend permission.
    const validUntil = performance.now() + this.leaseMs
    return new Promise((resolve, reject) => {
      const deadline = setTimeout(() => this.reconnect(), Math.min(this.leaseMs, 9000))
      this.requests.set(requestId, { resolve, reject, deadline, validUntil, ids })
      this.send({ $case: 'checkPolicy', value: { requestId, items } })
    })
  }

  report(result: Result): void {
    if (this.options.signal.aborted) return
    const previous = this.pending.get(result.operationId)
    if (previous && previous.result.sequence >= result.sequence) return
    this.pending.set(result.operationId, { result, expires: Date.now() + receiptTTL })
    if (this.leaseMs) this.send({ $case: 'result', value: result })
  }

  private flush(): void {
    for (const [id, entry] of this.pending) {
      if (entry.expires <= Date.now()) this.pending.delete(id)
      else if ((this.stream?.writableLength ?? 256) < 128)
        this.send({ $case: 'result', value: entry.result })
    }
  }

  private receive({ body }: ServerFrame): void {
    if (!body) return
    if (body.$case === 'ready') {
      const { generation, heartbeatSeconds, leaseSeconds } = body.value
      if (this.leaseMs || !generation || !heartbeatSeconds || leaseSeconds <= heartbeatSeconds)
        throw unavailable()
      clearTimeout(this.watchdog)
      this.leaseMs = Math.min(30, leaseSeconds) * 1000
      this.watchdog = setTimeout(() => this.reconnect(), this.leaseMs)
      this.interval = 1000
      const pulse = { generation, sent: 0, confirmed: 0 }
      this.pulse = pulse
      this.heartbeat = setInterval(
        () => {
          this.send({ $case: 'heartbeat', value: { generation, sequence: String(++pulse.sent) } })
          this.flush()
          this.events.reconcile()
        },
        Math.min(heartbeatSeconds, 10) * 1000
      )
      this.flush()
      this.events.reconcile()
      return
    }
    if (!this.leaseMs) throw unavailable()
    switch (body.$case) {
      case 'heartbeatAck': {
        const pulse = this.pulse
        const serial = Number(body.value.sequence)
        if (
          !pulse ||
          pulse.generation !== body.value.generation ||
          !Number.isSafeInteger(serial) ||
          serial <= pulse.confirmed ||
          serial > pulse.sent
        )
          throw unavailable()
        pulse.confirmed = serial
        // Renew stream liveness only. Grants expire unless a policy reply arrives.
        this.watchdog?.refresh()
        break
      }
      case 'policySnapshot': {
        const { requestId, items } = body.value
        const request = this.requests.get(requestId)
        if (!request) return
        if (items.length !== request.ids.size || !items.every((d) => request.ids.delete(d.itemId)))
          throw unavailable()
        clearTimeout(request.deadline)
        this.requests.delete(requestId)
        if (performance.now() >= request.validUntil) request.reject(unavailable())
        else request.resolve({ decisions: items, validUntil: request.validUntil })
        break
      }
      case 'catalogChanged':
        this.events.invalidate(body.value.itemId)
        break
      case 'disable':
        this.events.disable(body.value)
        break
      case 'resultAck': {
        const { operationId, sequence, revocationRevision } = body.value
        const receipt = this.pending.get(operationId)?.result
        if (
          receipt &&
          receipt.sequence === sequence &&
          receipt.revocationRevision === revocationRevision
        )
          this.pending.delete(operationId)
        break
      }
    }
  }
}
