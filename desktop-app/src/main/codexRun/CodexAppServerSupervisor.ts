import { spawn, type ChildProcess } from 'node:child_process'
import type { CodexAppServerLaunchOptions } from '../codexAppServerLaunch'

type NativeProcessEvent =
  | { id: number; type: 'listening'; pid: number; port: number }
  | { id: number; type: 'accepted'; port: number }
  | { id: number; type: 'exited' }

/** One private supervisor for the desktop's reconnectable native processes. */
export class CodexAppServerSupervisor {
  private worker?: ChildProcess
  private workerExited?: Promise<void>
  private readonly processes = new Map<number, (event: NativeProcessEvent) => void>()
  private nextId = 0
  private closed = false

  constructor(private readonly script: string) {}

  start(
    launch: CodexAppServerLaunchOptions,
    notify: (event: NativeProcessEvent) => void
  ): { stop(): Promise<void> } {
    const worker = this.worker ?? this.startWorker()
    if (!worker.connected || this.closed) throw new Error('native_supervisor_unavailable')
    const id = ++this.nextId
    const { promise: exited, resolve } = Promise.withResolvers<void>()
    this.processes.set(id, (event) => {
      if (event.type === 'exited') {
        this.processes.delete(id)
        resolve()
      }
      notify(event)
    })
    worker.send({ type: 'start', id, launch }, (error) => {
      if (error) this.processes.get(id)?.({ id, type: 'exited' })
    })
    return {
      stop: async () => {
        if (worker.connected && this.processes.has(id)) {
          worker.send({ type: 'stop', id }, (error) => {
            if (error && worker.connected) worker.disconnect()
          })
        }
        await exited
      }
    }
  }

  async shutdown(): Promise<void> {
    this.closed = true
    if (this.worker?.connected) this.worker.disconnect()
    await this.workerExited
  }

  private startWorker(): ChildProcess {
    if (this.closed) throw new Error('native_supervisor_unavailable')
    const worker = spawn(process.execPath, [this.script], {
      env: {
        ELECTRON_RUN_AS_NODE: '1',
        ...(process.env.SystemRoot && { SystemRoot: process.env.SystemRoot }),
        ...(process.env.WINDIR && { WINDIR: process.env.WINDIR })
      },
      // The worker must see its IPC peer disappear even if the desktop's Unix
      // process group is killed. It owns the separate native process groups.
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      windowsHide: true
    })
    this.worker = worker
    this.workerExited = new Promise<void>((resolve) => {
      const finish = (): void => {
        for (const [id, notify] of this.processes) notify({ id, type: 'exited' })
        if (this.worker === worker) this.worker = undefined
        resolve()
      }
      worker.on('message', (event: NativeProcessEvent) => {
        this.processes.get(event.id)?.(event)
      })
      // There are no output streams to drain. Electron's Node child can exit
      // after IPC disconnect without emitting ChildProcess 'close'.
      worker.once('exit', finish)
      worker.on('error', () => {
        if (worker.connected) worker.disconnect()
        if (worker.pid === undefined) finish()
      })
    })
    return worker
  }
}
