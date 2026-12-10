import { execFile, spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Standalone Node process entry. */
const windows = process.platform === 'win32'
const transportLogTarget = 'codex_app_server_transport::transport::websocket'
const servers = new Map()

function notify(event) {
  if (process.connected) process.send(event, () => undefined)
}

function start(id, { command, args, cwd, env }) {
  if (!process.connected || servers.has(id)) return
  const child = spawn(command, args, {
    cwd,
    env: {
      ...env,
      NO_COLOR: '1',
      LOG_FORMAT: 'json',
      RUST_LOG: `${transportLogTarget}=info`
    },
    stdio: ['ignore', 'ignore', 'pipe'],
    detached: !windows,
    shell: windows && command === 'codex',
    windowsHide: true
  })
  const server = { child }
  servers.set(id, server)
  child.on('error', () => undefined)
  child.once('close', () => {
    clearTimeout(server.force)
    servers.delete(id)
    notify({ id, type: 'exited' })
  })
  const log = createInterface({ input: child.stderr, terminal: false })
  log.on('error', () => stop(server))
  log.on('line', (line) => {
    const listening = /^\s*listening on: ws:\/\/127\.0\.0\.1:(\d{1,5})\s*$/.exec(line)
    if (listening) {
      notify({ id, type: 'listening', pid: child.pid, port: Number(listening[1]) })
      return
    }
    const peer = acceptedLocalPeer(line)
    if (peer !== undefined) notify({ id, type: 'accepted', port: peer })
  })
}

function acceptedLocalPeer(line) {
  if (!line.startsWith('{') || line.length > 1024) return
  try {
    const event = JSON.parse(line)
    if (
      event.target !== transportLogTarget ||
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

function stop(server) {
  if (!server || server.stopping || !server.child.pid) return
  server.stopping = true
  const { child } = server
  if (windows) {
    // The installed CLI may be reached through a command launcher.
    const root = process.env.SystemRoot ?? process.env.WINDIR ?? 'C:\\Windows'
    execFile(
      join(root, 'System32', 'taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'],
      { timeout: 5_000, windowsHide: true },
      (error) => {
        if (error && child.exitCode === null && child.signalCode === null) child.kill()
      }
    )
    return
  }
  const signalGroup = (signal) => {
    try {
      process.kill(-child.pid, signal)
    } catch (error) {
      if (error?.code !== 'ESRCH') child.kill(signal)
    }
  }
  signalGroup('SIGTERM')
  server.force = setTimeout(() => signalGroup('SIGKILL'), 1500)
}

process.on('message', ({ type, id, launch }) => {
  if (type === 'start') start(id, launch)
  if (type === 'stop') stop(servers.get(id))
})
process.once('disconnect', () => {
  for (const server of servers.values()) stop(server)
})
