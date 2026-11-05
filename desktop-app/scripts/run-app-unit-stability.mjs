#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'

const appRoot = resolve(import.meta.dirname, '..')
const targetFile = 'src/renderer/src/App.test.tsx'
const targetName = 'renders every completed command and wait item in a historical commentary replay'
// These single-file checks use one process-isolated worker. A full round starts
// the unit project and each existing local-Git file in fresh processes: Vitest 4
// can exhaust its per-file fork lifecycle before it boots the last local-Git
// worker. This preserves every test's fork isolation, deadline, scenario,
// assertion, retry, and skip while retaining child-process MCP/Pipe semantics.
const singleFileWorkerArgs = ['--pool=forks', '--no-file-parallelism', '--maxWorkers=1']
const unitProjectWorkerArgs = ['--pool=forks', '--maxWorkers=2']
const localGitProjectWorkerArgs = ['--pool=forks', '--no-file-parallelism', '--maxWorkers=1']
const localGitTestFiles = [
  'src/main/localGit/GitManager.integration.test.ts',
  'src/main/localGit/LocalBranchService.test.ts',
  'src/main/localGit/LocalCommitService.test.ts',
  'src/main/localGit/LocalPushService.test.ts',
  'src/main/localGit/LocalGitService.integration.test.ts',
  'src/main/localGit/LocalGitService.test.ts',
  'src/main/localGit/reviewSnapshot.test.ts'
]

const checks = [
  {
    id: 'historical-replay',
    label: 'historical commentary replay',
    repetitions: 50,
    args: ['run', targetFile, '--testNamePattern', targetName, '--reporter=dot'],
    workerArgs: singleFileWorkerArgs
  },
  {
    id: 'app-file',
    label: 'App.test.tsx',
    repetitions: 10,
    args: ['run', targetFile, '--reporter=dot'],
    workerArgs: singleFileWorkerArgs
  },
  {
    id: 'full-unit',
    label: 'full unit suite',
    repetitions: 3,
    commands: [
      {
        label: 'unit project',
        args: ['run', '--project=unit', '--reporter=dot'],
        workerArgs: unitProjectWorkerArgs
      },
      ...localGitTestFiles.map((testFile) => ({
        label: `local-Git integration: ${testFile}`,
        args: ['run', testFile, '--project=local-git-integration', '--reporter=dot'],
        workerArgs: localGitProjectWorkerArgs
      }))
    ]
  }
]

let selectedCheck
let selectedRepetitions
for (const argument of process.argv.slice(2)) {
  if (argument === '--help') {
    console.log(
      'Usage: node scripts/run-app-unit-stability.mjs [--check=historical-replay|app-file|full-unit] [--repetitions=N]'
    )
    process.exit(0)
  } else if (argument.startsWith('--check=') && selectedCheck === undefined) {
    selectedCheck = argument.slice('--check='.length)
    if (!checks.some((check) => check.id === selectedCheck)) {
      throw new Error(`Unknown stability check: ${selectedCheck}`)
    }
  } else if (argument.startsWith('--repetitions=') && selectedRepetitions === undefined) {
    const value = argument.slice('--repetitions='.length)
    selectedRepetitions = Number(value)
    if (
      !/^\d+$/.test(value) ||
      !Number.isSafeInteger(selectedRepetitions) ||
      selectedRepetitions < 1
    ) {
      throw new Error('Stability repetitions must be a positive integer.')
    }
  } else {
    throw new Error(`Unknown or repeated stability argument: ${argument}`)
  }
}

for (const check of checks.filter((value) => !selectedCheck || value.id === selectedCheck)) {
  const durations = []
  const repetitions = selectedRepetitions ?? check.repetitions
  for (let attempt = 1; attempt <= repetitions; attempt += 1) {
    const startedAt = performance.now()
    const commands = check.commands ?? [check]
    const failedCommand = commands.find((command) => {
      console.log(
        JSON.stringify({
          check: check.label,
          repetition: attempt,
          command: command.label ?? check.label,
          state: 'started'
        })
      )
      const result = spawnSync(
        process.execPath,
        ['node_modules/vitest/vitest.mjs', ...command.args, ...command.workerArgs],
        {
          cwd: appRoot,
          env: process.env,
          stdio: 'inherit'
        }
      )
      return result.status !== 0
    })
    const durationMs = Math.round(performance.now() - startedAt)
    durations.push(durationMs)
    if (failedCommand) {
      throw new Error(
        `${check.label} (${failedCommand.label ?? 'test command'}) failed on repetition ${attempt}/${repetitions} after ${durationMs}ms.`
      )
    }
  }
  console.log(
    JSON.stringify({
      check: check.label,
      repetitions,
      minDurationMs: Math.min(...durations),
      maxDurationMs: Math.max(...durations),
      averageDurationMs: Math.round(
        durations.reduce((total, value) => total + value, 0) / durations.length
      )
    })
  )
}
