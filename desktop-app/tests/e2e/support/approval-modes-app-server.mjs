#!/usr/bin/env node

import { spawn } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { createInterface } from 'node:readline'

const argv = process.argv.slice(2)
const version = argv.includes('--version')
const rpcLogPath = process.env.DASWORK_E2E_APPROVAL_RPC_LOG_PATH
if (!version && !rpcLogPath)
  throw new Error('Approval mode E2E app-server requires an RPC log path.')

// `codex` on the fixture PATH runs the locked native executable with the owned TLS CA.
const native = spawn('codex', version ? argv : ['app-server', ...argv], {
  stdio: version ? 'inherit' : ['pipe', 'pipe', 'inherit']
})
native.once('close', (code) => process.exit(code ?? 1))
native.once('error', (error) => {
  process.stderr.write(`Cannot start the approval-mode app-server: ${error.code}\n`)
  process.exit(1)
})

if (!version) {
  const pending = new Map()
  const traced = new Set(['thread/start', 'thread/resume', 'turn/start'])
  const request = createInterface({ input: process.stdin, crlfDelay: Infinity })
  request.on('line', (line) => {
    const message = JSON.parse(line)
    if (traced.has(message.method) && message.id !== undefined) pending.set(message.id, message)
    native.stdin.write(`${line}\n`)
  })
  request.on('close', () => native.stdin.end())
  native.stdin.on('error', () => request.close())

  createInterface({ input: native.stdout, crlfDelay: Infinity }).on('line', (line) => {
    const { id, result, method } = JSON.parse(line)
    const call = method === undefined ? pending.get(id) : undefined
    if (call && result) {
      const turnId = result.turn?.id
      const threadId = result.thread?.id ?? call.params?.threadId
      appendFileSync(rpcLogPath, `${JSON.stringify({ ...call, threadId, turnId })}\n`, 'utf8')
    }
    if (call) pending.delete(id)
    process.stdout.write(`${line}\n`)
  })
}
