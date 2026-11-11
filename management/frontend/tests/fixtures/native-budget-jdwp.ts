import { createConnection, type Socket } from 'node:net';

// Closed test driver: inspect method locations, set/clear breakpoints, resume. No invocation or value writes.
const handshake = Buffer.from('JDWP-Handshake');
type Location = { tag: number; type: bigint; method: bigint; index: bigint };
export type BudgetBreakpoint = {
  requestId: number;
  method: string;
  sourceLine?: number;
  suspendPolicy: 'ALL' | 'EVENT_THREAD';
  location: Location;
};
type Stop = { requestId: number; thread: bigint; suspendPolicy: number; location: Location };
const integer = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeInt32BE(n);
  return b;
};
const string = (s: string) => Buffer.concat([integer(Buffer.byteLength(s)), Buffer.from(s)]);
class Reader {
  offset = 0;
  constructor(readonly buffer: Buffer) {}
  byte() {
    return this.buffer.readUInt8(this.offset++);
  }
  int() {
    const n = this.buffer.readInt32BE(this.offset);
    this.offset += 4;
    return n;
  }
  id(size: number) {
    let n = 0n;
    for (let i = 0; i < size; i++) n = (n << 8n) | BigInt(this.byte());
    return n;
  }
  text() {
    const size = this.int();
    const s = this.buffer.toString('utf8', this.offset, this.offset + size);
    this.offset += size;
    return s;
  }
}

export class NativeBudgetDebugger {
  private socket!: Socket;
  private bytes = Buffer.alloc(0);
  private ready = false;
  private sequence = 0;
  private pending = new Map<number, { resolve: (b: Buffer) => void; reject: (e: Error) => void }>();
  private stops: Stop[] = [];
  private breakpoints = new Set<number>();
  private ids = { object: 0, reference: 0, method: 0 };
  private error?: Error;
  async connect(port: number) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Owned loopback debugger port required');
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Owned debugger handshake timeout')), 10_000);
      this.socket = createConnection({ host: '127.0.0.1', port });
      this.socket.once('connect', () => this.socket.write(handshake));
      this.socket.on('error', () => {
        const error = new Error('Owned debugger transport failed');
        this.error = error;
        reject(error);
        for (const pending of this.pending.values()) pending.reject(error);
      });
      this.socket.on('data', chunk => {
        this.bytes = Buffer.concat([this.bytes, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
        try {
          if (!this.ready) {
            if (this.bytes.length < handshake.length) return;
            if (!this.bytes.subarray(0, handshake.length).equals(handshake))
              throw new Error('Invalid debugger handshake');
            this.bytes = this.bytes.subarray(handshake.length);
            this.ready = true;
            clearTimeout(timeout);
            resolve();
          }
          this.consume();
        } catch {
          this.error = new Error('Owned debugger protocol failed');
          reject(this.error);
          for (const pending of this.pending.values()) pending.reject(this.error);
          this.socket.destroy();
        }
      });
    });
    const sizes = new Reader(await this.command(1, 7));
    sizes.int();
    this.ids.method = sizes.int();
    this.ids.object = sizes.int();
    this.ids.reference = sizes.int();
    sizes.int();
    if (Object.values(this.ids).some(size => size !== 4 && size !== 8))
      throw new Error('Unsupported debugger ID width');
  }
  private id(n: bigint, size: number) {
    const b = Buffer.alloc(size);
    for (let i = size - 1; i >= 0; i--) {
      b[i] = Number(n & 255n);
      n >>= 8n;
    }
    return b;
  }
  private location(r: Reader): Location {
    return { tag: r.byte(), type: r.id(this.ids.reference), method: r.id(this.ids.method), index: r.id(8) };
  }
  private consume() {
    while (this.bytes.length >= 11) {
      const size = this.bytes.readUInt32BE(0);
      if (size < 11 || size > 1024 * 1024) throw new Error('Debugger packet bound');
      if (this.bytes.length < size) return;
      const packet = this.bytes.subarray(0, size);
      this.bytes = this.bytes.subarray(size);
      const id = packet.readUInt32BE(4);
      if (packet[8] === 128) {
        const pending = this.pending.get(id);
        if (!pending) throw new Error('Unknown debugger reply');
        this.pending.delete(id);
        const code = packet.readUInt16BE(9);
        if (code) pending.reject(new Error('Owned debugger command error ' + code));
        else pending.resolve(packet.subarray(11));
      } else {
        if (packet[9] !== 64 || packet[10] !== 100) throw new Error('Unexpected debugger event');
        const r = new Reader(packet.subarray(11));
        const suspendPolicy = r.byte();
        const count = r.int();
        for (let i = 0; i < count; i++) {
          const kind = r.byte();
          const requestId = r.int();
          if (kind === 2)
            this.stops.push({ requestId, thread: r.id(this.ids.object), suspendPolicy, location: this.location(r) });
          else if (kind === 90) r.id(this.ids.object);
          else throw new Error('Unexpected debugger event kind ' + kind);
        }
      }
    }
  }
  private async command(set: number, command: number, payload = Buffer.alloc(0)) {
    if (this.error) throw this.error;
    const id = ++this.sequence;
    const header = Buffer.alloc(11);
    header.writeUInt32BE(11 + payload.length);
    header.writeUInt32BE(id, 4);
    header[9] = set;
    header[10] = command;
    return new Promise<Buffer>((resolve, reject) => {
      const timeout = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error('Owned debugger command timeout'));
      }, 10_000);
      this.pending.set(id, {
        resolve: b => {
          clearTimeout(timeout);
          resolve(b);
        },
        reject: e => {
          clearTimeout(timeout);
          reject(e);
        }
      });
      this.socket.write(Buffer.concat([header, payload]));
    });
  }
  async breakpoint(
    className: string,
    methodName: string,
    sourceLine?: number,
    suspendPolicy: 'ALL' | 'EVENT_THREAD' = 'ALL'
  ): Promise<BudgetBreakpoint> {
    if (!['NativeBudgetIntentRepository', 'NativeBudgetAdjustmentHandler', 'GatewayCredentialDeliveryStore',
      'NativeSessionKeyRepository', 'NativeSessionAccessRepository'].includes(className))
      throw new Error('Closed gateway debugger class required');
    const classes = new Reader(
      await this.command(1, 2, string('Lorg/dromara/web/enterprise/gateway/' + className + ';'))
    );
    if (classes.int() !== 1) throw new Error('Exactly one loaded budget class required');
    const tag = classes.byte(),
      type = classes.id(this.ids.reference);
    classes.int();
    const methods = new Reader(await this.command(2, 5, this.id(type, this.ids.reference)));
    const matches: bigint[] = [];
    const count = methods.int();
    for (let i = 0; i < count; i++) {
      const method = methods.id(this.ids.method),
        name = methods.text();
      methods.text();
      methods.int();
      if (name === methodName) matches.push(method);
    }
    if (matches.length !== 1) throw new Error('Exactly one budget method required');
    const method = matches[0];
    const lines = new Reader(
      await this.command(6, 1, Buffer.concat([this.id(type, this.ids.reference), this.id(method, this.ids.method)]))
    );
    const start = lines.id(8);
    lines.id(8);
    const entries = lines.int();
    const locations: bigint[] = [];
    for (let i = 0; i < entries; i++) {
      const index = lines.id(8),
        line = lines.int();
      if (line === sourceLine) locations.push(index);
    }
    if (sourceLine !== undefined && !locations.length) throw new Error('Current JAR lacks expected budget source line');
    const location = { tag, type, method, index: sourceLine === undefined ? start : locations[0] };
    const encoded = Buffer.concat([
      Buffer.from([tag]),
      this.id(type, this.ids.reference),
      this.id(method, this.ids.method),
      this.id(location.index, 8)
    ]);
    const response = new Reader(
      await this.command(
        15,
        1,
        Buffer.concat([Buffer.from([2, suspendPolicy === 'ALL' ? 2 : 1]), integer(1), Buffer.from([7]), encoded])
      )
    );
    const requestId = response.int();
    this.breakpoints.add(requestId);
    return { requestId, method: className + '.' + methodName, sourceLine, suspendPolicy, location };
  }
  async waitStopped(point: BudgetBreakpoint) {
    const until = Date.now() + 20_000;
    while (Date.now() < until) {
      if (this.error) throw this.error;
      const index = this.stops.findIndex(stop => stop.requestId === point.requestId);
      if (index >= 0) {
        const stop = this.stops.splice(index, 1)[0];
        if (
          stop.suspendPolicy !== (point.suspendPolicy === 'ALL' ? 2 : 1) ||
          Object.keys(point.location).some(
            k => stop.location[k as keyof Location] !== point.location[k as keyof Location]
          )
        )
          throw new Error('Budget breakpoint suspension mismatch');
        const status = new Reader(await this.command(11, 4, this.id(stop.thread, this.ids.object)));
        const threadStatus = status.int(),
          suspendStatus = status.int();
        if (!(suspendStatus & 1)) throw new Error('Original sender thread must be suspended');
        return {
          method: point.method,
          sourceLine: point.sourceLine,
          suspendPolicy: point.suspendPolicy,
          threadStatus,
          suspendStatus,
          atMillis: Date.now(),
          locationIndex: stop.location.index.toString()
        };
      }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    throw new Error('Original budget sender did not reach breakpoint');
  }
  async clear(point: BudgetBreakpoint) {
    await this.command(15, 2, Buffer.concat([Buffer.from([2]), integer(point.requestId)]));
    this.breakpoints.delete(point.requestId);
  }
  async resume() {
    await this.command(1, 9);
  }
  async close() {
    if (!this.socket) return;
    if (!this.error && this.ready) {
      for (const id of this.breakpoints) await this.command(15, 2, Buffer.concat([Buffer.from([2]), integer(id)]));
      await this.resume();
    }
    this.socket.destroy();
  }
}
