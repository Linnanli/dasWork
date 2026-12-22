import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { verifySidebarSearch } from './verify-sidebar-search.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript native fixture. */
const quote = (value) => "'" + value.replaceAll("'", "'\\''") + "'"

// The model fixture asks the real native shell to write only inside this run's disposable
// directories. No workdir is supplied. A wrong default directory stops all writes.
function writeMarkers(body, { cwd, roots, marker, callId }) {
  const tool = body.tools.find((item) =>
    ['exec_command', 'shell_command', 'shell'].includes(item.name)
  )
  assert(tool, 'Native shell tool unavailable')
  const command = [
    'test "$(pwd -P)" = ' + quote(cwd),
    ...roots.map((root) => 'pwd -P > ' + quote(root === cwd ? marker : join(root, marker))),
    'printf sidebar-write-ok'
  ].join(' && ')
  const args =
    tool.name === 'exec_command'
      ? { cmd: command, login: false }
      : {
          command:
            tool.parameters?.properties?.command?.type === 'array'
              ? ['/bin/sh', '-c', command]
              : command
        }
  return {
    type: 'function_call',
    call_id: callId,
    name: tool.name,
    arguments: JSON.stringify(args)
  }
}

export function createSidebarActionsProbe({ production, scratch, report, sha }) {
  const {
    ProjectStore,
    ProjectService,
    ProjectApiService,
    validateLocalRoot,
    localProjectDetails,
    ConversationActions,
    approvedEnvironment,
    withProjectEnvironmentChange,
    startConversation,
    persistProjectAssignmentForThread,
    approvalSettingsForMode,
    workbenchHistory
  } = production
  const directories = new Map(
    ['design', 'assets', 'site', 'default'].map((key) => [join(scratch, key), key])
  )
  const [design, assets, site, primary] = directories.keys()
  for (const path of directories.keys()) mkdirSync(path)
  const evidence = { turns: [], restarts: 0, nonChatRequests: 0 }
  report.sidebarProjects = evidence
  report.sidebarActionsSha256 = sha(readFileSync(new URL(import.meta.url)))
  const fingerprint = (id) => sha(id).slice(0, 12)
  let current

  function settings({ threadId, threadSettings }) {
    if (current && threadId === current.native?.id) current.settings = threadSettings
  }

  function observe(method, result, params) {
    if (!current) return
    if (method === 'turn/start') current.turn = params.sandboxPolicy
    if (method === 'thread/read' && result.thread.status.type === 'idle')
      current.tail = { id: result.thread.id, environments: result.thread.environments }
    if (!['thread/start', 'thread/resume'].includes(method)) return
    const { cwd, approvalPolicy } = result
    current.native = { method, id: result.thread.id, cwd, approvalPolicy }
  }

  function response(body) {
    assert(current, 'Unexpected inference during sidebar operation')
    current.requests++
    const history = JSON.stringify(body.input)
    for (const label of current.history)
      assert(history.includes('answer-' + label), 'Missing original history')
    for (const label of current.absent)
      assert(!history.includes('answer-' + label), 'Unrelated history')
    if (current.marker && current.requests === 1) return writeMarkers(body, current)
    assert.equal(current.requests, current.marker ? 2 : 1, 'Unexpected model retry')
    if (current.marker) {
      const result = body.input.find(
        (item) => item.type === 'function_call_output' && item.call_id === current.callId
      )
      assert(String(result?.output).includes('sidebar-write-ok'), 'Native marker write failed')
    }
    return {
      id: 'message-' + randomUUID(),
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'answer-' + current.label }]
    }
  }

  async function verify({ root, session, restart, options, executeChat, fresh }) {
    const projectFile = join(root, 'projects', 'state.json')
    let projects = ProjectStore.onDisk(projectFile)
    options.approvedEnvironment = async (id, requestId) =>
      approvedEnvironment(await projects.getState(), id, requestId)
    const scope = () => ({
      tasks: session().tasks,
      store: projects,
      isRunning: () => false,
      signal: AbortSignal.timeout(90_000),
      changed: async () => {}
    })
    const actions = () => new ConversationActions(scope())
    const editor = () =>
      new ProjectApiService({
        store: projects,
        validateLocalRoot,
        confirmProjectSources: async (roots) => roots.every((path) => directories.has(path)),
        withProjectEnvironmentChange: (work) => withProjectEnvironmentChange(scope(), work)
      })
    const cold = async () => {
      await restart()
      projects = ProjectStore.onDisk(projectFile)
      evidence.restarts++
    }
    const effects = () => [
      report.nativeTurnStarts,
      report.fixtureModelRequests,
      report.bootstrapReads
    ]
    let expectedEffects = effects()
    const noInference = () => {
      evidence.nonChatRequests += report.fixtureModelRequests - expectedEffects[1]
      assert.deepEqual(effects(), expectedEffects, 'Unexpected inference during sidebar operation')
    }
    const chat = async (
      label,
      { selection, previous, cwd, roots, history = [], absent = [], write = false }
    ) => {
      noInference()
      evidence.checkpoint = label
      const body = previous ? { threadId: previous.id } : { projectSelection: selection }
      const { executionTarget, projectAssignment } = await startConversation({
        request: { body, messages: [] },
        projectService: new ProjectService({ store: projects, validateLocalRoot })
      })
      const expected = { cwd, runtimeWorkspaceRoots: roots }
      assert.deepEqual(
        executionTarget,
        expected,
        'Project service resolved an unexpected directory'
      )
      current = {
        label,
        cwd,
        roots,
        history,
        absent,
        requests: 0,
        ...(write && { marker: '.sidebar-' + label, callId: 'call-' + randomUUID() })
      }
      const request = {
        ...fresh(label),
        workflowRequestId: previous?.requestId,
        target: executionTarget,
        approvalSettings: approvalSettingsForMode('request-approval', executionTarget, scratch),
        onStarted: (threadId) =>
          persistProjectAssignmentForThread({ threadId, projectStore: projects, projectAssignment })
      }
      assert.equal((await executeChat(request)).phase, 'COMPLETED')
      const owner = await session().store.readSessionOriginal(request.requestId)
      const id = owner.nativeThreadId
      if (previous) assert.equal(id, previous.id)
      const native = current.native
      assert.equal(native.method, previous ? 'thread/resume' : 'thread/start')
      assert.equal(native.id, id)
      assert.deepEqual(owner.environment, expected, 'Durable owner environment mismatch')
      assert.equal(native.cwd, cwd, 'Unexpected native cwd')
      // The native start response can have an empty initial workspace list. Inspect
      // the actual local environment returned by thread/read after the completed turn.
      assert.deepEqual(
        current.tail,
        {
          id,
          environments: [{ environmentId: 'local', cwd, runtimeWorkspaceRoots: roots }]
        },
        'Unexpected live native environment'
      )
      assert.deepEqual(current.turn, request.approvalSettings.sandboxPolicy, 'Turn policy mismatch')
      assert.equal(native.approvalPolicy, 'on-request')
      assert.equal(current.settings?.cwd, cwd, 'Missing or unexpected native settings')
      const policy = current.settings.sandboxPolicy
      assert.equal(policy.type, 'workspaceWrite')
      assert.equal(policy.networkAccess, false)
      // Native workspace-write treats cwd as an implicit writable root.
      const writable = new Set([native.cwd, ...policy.writableRoots])
      assert.deepEqual(writable, new Set(roots), 'Unexpected sandbox writable roots')
      if (write)
        for (const path of roots)
          assert.equal(
            readFileSync(join(path, current.marker), 'utf8').trim(),
            cwd,
            'Wrong file destination'
          )
      assert.deepEqual(effects(), [
        expectedEffects[0] + 1,
        expectedEffects[1] + (write ? 2 : 1),
        expectedEffects[2] + 1
      ])
      expectedEffects = effects()
      const thread = fingerprint(id)
      if (!report.actualThreads.includes(thread)) report.actualThreads.push(thread)
      report.actualTurns.push({
        nativeThreadId: thread,
        nativeTurnId: fingerprint(owner.workflow.turn.nativeTurnId),
        nativeResult: owner.workflow.turn.nativeResult
      })
      evidence.turns.push({
        label,
        thread,
        method: native.method,
        cwd: directories.get(native.cwd),
        workspaceRoots: current.tail.environments[0].runtimeWorkspaceRoots.map((path) =>
          directories.get(path)
        ),
        sandbox: policy.type,
        policySource: 'thread/settings/updated',
        writableRoots: [...writable].map((path) => directories.get(path)),
        filesVerified: write ? roots.length : 0,
        requests: current.requests
      })
      current = undefined
      delete evidence.checkpoint
      return { id, requestId: request.requestId }
    }

    const makeProject = async (name, sourceRoots) => {
      const project = await editor().createLocalProject({ name, sourceRoots })
      return { projectKind: 'local', projectId: project.id }
    }
    const sourceRoots = [design, assets]
    const source = await makeProject('设计中心', sourceRoots)
    const target = await makeProject('产品网站', [site])
    const editTarget = async (sourceRoots) =>
      editor().editLocalProject({
        selection: target,
        expected: localProjectDetails(await projects.getState(), target),
        name: '产品网站',
        sourceRoots,
        defaultCwd: primary
      })
    const first = await chat('first', { selection: source, cwd: design, roots: sourceRoots })
    const query = 'sidebaroldbody'
    const original = await chat(query, {
      previous: first,
      cwd: design,
      roots: sourceRoots,
      history: ['first']
    })
    const other = await chat('independent', {
      selection: target,
      cwd: site,
      roots: [site],
      absent: ['first']
    })
    await cold()
    await verifySidebarSearch({
      tasks: session().tasks,
      workbenchHistory,
      report,
      threadId: original.id,
      query
    })
    report.checks.push('search_old_message_across_account_owned_native_histories')
    const forkId = randomUUID()
    const forkInput = { threadId: original.id, requestId: forkId }
    const rejected = new ConversationActions({
      ...scope(),
      store: {
        getState: () => projects.getState(),
        update: async () => {
          throw new Error('Fixture project save failure')
        }
      }
    })
    const listed = async () =>
      (await session().tasks.listWorkbenchThreads()).map((entry) => entry.threadId).sort()
    const previousIds = await listed()
    const journal = session().store
    const saveOwner = journal.updateSession
    let interrupted = false
    journal.updateSession = async function (owner) {
      if (owner.pendingForkThreadId && !interrupted) {
        interrupted = true
        throw new Error('Fixture fork receipt save failure')
      }
      return saveOwner.call(this, owner)
    }
    try {
      await assert.rejects(rejected.fork(forkInput), /Fixture project save failure/)
    } finally {
      journal.updateSession = saveOwner
    }
    assert(interrupted)
    const receipt = await session().store.readSessionOriginal(forkId)
    assert(receipt.pendingForkThreadId)
    assert.equal(receipt.nativeThreadId, null)
    assert.deepEqual(await listed(), previousIds)
    assert.equal(
      (await projects.getState()).threadProjectAssignments[receipt.pendingForkThreadId],
      undefined
    )
    await cold()
    assert.deepEqual(await listed(), previousIds)
    const { threadId: fork } = await actions().fork({ ...forkInput, requestId: randomUUID() })
    assert.equal(fork, receipt.pendingForkThreadId)
    assert.notEqual(fork, original.id)
    assert.equal((await actions().fork(forkInput)).threadId, fork)
    const publishedIds = await listed()
    assert.deepEqual(publishedIds, [...previousIds, fork].sort())
    const nativeCalls = report.observedNativeMethods.filter(
      (method) => method === 'thread/fork'
    ).length
    assert.equal(nativeCalls, 1)
    evidence.forkRecovery = {
      pending: fingerprint(receipt.pendingForkThreadId),
      published: fingerprint(fork),
      nativeCalls,
      afterFailure: previousIds.length,
      afterRetry: publishedIds.length
    }
    report.checks.push('interrupted_fork_receipt_write_retried_without_another_native_fork')
    report.checks.push('failed_fork_project_commit_recovered_once_with_new_request_after_restart')
    report.checks.push('fork_separate_owner_verified_cold_tail_idempotent')

    const changes = actions()
    const input = { threadIds: [other.id, original.id, original.id], projectId: target.projectId }
    const before = await projects.getState()
    const preview = await changes.move(input)
    assert.equal(preview.status, 'confirmation')
    assert.deepEqual(preview.folders, sourceRoots)
    assert.deepEqual(await projects.getState(), before)
    await editTarget([site, primary])
    const refreshed = await changes.move({ ...input, confirmation: preview.confirmation })
    assert.equal(refreshed.status, 'confirmation')
    assert.deepEqual(refreshed.folders, sourceRoots)
    assert.deepEqual(await changes.move({ ...input, confirmation: refreshed.confirmation }), {
      status: 'moved',
      threadIds: [original.id]
    })
    const roots = [site, primary, ...sourceRoots]
    for (const [thread, cwd] of [
      [original, primary],
      [other, site]
    ]) {
      assert.deepEqual(await options.approvedEnvironment(thread.id, thread.requestId), {
        cwd,
        runtimeWorkspaceRoots: roots
      })
    }
    assert.equal(await options.approvedEnvironment(fork, forkId), undefined)
    noInference()
    report.checks.push(
      'mixed_move_reconfirms_changed_sources_and_preserves_existing_cwd_without_inference'
    )
    await cold()
    const moved = await chat('moved', {
      previous: original,
      cwd: primary,
      roots,
      history: ['first', query],
      write: true
    })
    report.checks.push('move_preserves_original_thread_history_and_verified_environment')
    await chat('branched', {
      previous: { id: fork, requestId: forkId },
      cwd: design,
      roots: sourceRoots,
      history: ['first', query],
      absent: ['moved']
    })
    await chat('existing', {
      previous: other,
      cwd: site,
      roots,
      history: ['independent'],
      absent: ['first'],
      write: true
    })
    const created = await chat('new', {
      selection: target,
      cwd: primary,
      roots,
      absent: ['first', 'independent'],
      write: true
    })
    assert(![original.id, other.id, fork].includes(created.id))
    report.checks.push('target_existing_and_new_threads_use_approved_roots_with_distinct_cwd')
    await cold()
    assert.equal(await session().tasks.readWorkbenchExecution(fork), undefined)
    assert.equal(await session().tasks.readWorkbenchExecution(original.id), undefined)
    noInference()
    report.checks.push('original_and_fork_independent_inputs_and_separate_cold_recovery')

    const saved = await projects.getState()
    await assert.rejects(editTarget([primary, ...sourceRoots]), /会话仍在使用/)
    assert.deepEqual(await projects.getState(), saved)
    const narrowed = [site, primary, design]
    await editTarget(narrowed)
    assert.deepEqual(await actions().move({ threadIds: [moved.id], projectId: null }), {
      status: 'moved',
      threadIds: [moved.id]
    })
    noInference()
    await cold()
    await chat('edited', {
      previous: created,
      cwd: primary,
      roots: narrowed,
      history: ['new'],
      write: true
    })
    const detached = await chat('detached', {
      previous: moved,
      cwd: primary,
      roots: [primary],
      history: ['first', 'moved'],
      absent: ['branched'],
      write: true
    })
    report.checks.push('referenced_cwd_protected_source_removal_and_detach_verified_after_restart')
    assert.deepEqual(
      await actions().move({ threadIds: [detached.id], projectId: target.projectId }),
      {
        status: 'moved',
        threadIds: [detached.id]
      }
    )
    await cold()
    await chat('covered', {
      previous: detached,
      cwd: primary,
      roots: narrowed,
      history: ['detached'],
      write: true
    })
    report.checks.push('already_covered_move_needs_no_confirmation_and_no_inference')

    const deletion = actions()
    await assert.rejects(deletion.delete({ threadId: original.id }), /引用/)
    const pending = await deletion.delete({ threadId: fork })
    assert.deepEqual(pending.childThreadIds, [])
    assert.equal(
      (await deletion.delete({ threadId: fork, confirmation: pending.confirmation })).status,
      'deleted'
    )
    assert.equal((await projects.getState()).threadProjectAssignments[fork], undefined)
    await cold()
    assert(!(await session().tasks.listWorkbenchThreads()).some((t) => t.threadId === fork))
    await assert.rejects(session().tasks.withWorkbenchHistory(fork, (c) => c.readThread(fork)))
    assert.equal(await session().tasks.readWorkbenchExecution(original.id), undefined)
    noInference()
    assert.equal(
      new Set(report.actualTurns.map((turn) => turn.nativeTurnId)).size,
      report.nativeTurnStarts
    )
    report.checks.push('native_delete_detaches_fork_and_protects_referenced_original')
  }
  return { observe, settings, response, verify }
}
