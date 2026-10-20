import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { _electron, expect } from '@playwright/test'
import electronExecutable from 'electron'
import { binaryPath } from './verify-native-provider-key-refresh.mjs'
import { mainModuleSource } from './main-module-source.mjs'
import { createEnterpriseNativeChatFixture } from './fixtures/enterprise-native-chat-fixture.mjs'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Explicit local network fixture; the complete production Electron entry is unchanged. */
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  steer = process.argv.includes('--steer'),
  goal = process.argv.includes('--goal') || process.argv.includes('--goal-existing'),
  goalRound = process.argv.includes('--goal-existing') ? 2 : 1,
  tools = process.argv.includes('--tools'),
  skills = process.argv.includes('--skills'),
  plugins = process.argv.includes('--plugins'),
  root = realpathSync(mkdtempSync(join(tmpdir(), 'daswork-original-workbench-'))),
  userData = join(root, 'profile'),
  workspace = join(root, 'project'),
  output = join(root, 'production.cjs'),
  report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    scope: 'complete-production-main-preload-original-app-native-local-network-authority',
    completedTurns: 0,
    steerProbe: steer,
    goalProbe: goal,
    ...(goal ? { goalRound } : {}),
    toolsProbe: tools,
    skillsProbe: skills,
    pluginsProbe: plugins,
    checks: [],
    failures: [],
    resourcesClosed: false,
    paidCalls: 0,
    costCny: '0.00',
    limitations: [
      'Complete production Main, preload, original App, task driver, native host and pinned app-server run without replacing IPC handlers. Login, business authority and Provider responses are explicit local network fixtures.',
      'Actual Electron safeStorage reads the Main-owned owner journal for fixture assertions. No saved key or private runtime configuration is exposed to Renderer.',
      'This verifies login, original model selection and three UI executions; --goal and --goal-existing also verify two automatic native turns in one generation. It does not prove real Java/PG/LiteLLM grants, paid budgets or credential renewal during a long Goal.'
    ]
  }
let application,
  fixture,
  ownedPids = [],
  skillPath
const skillCatalogMarker = 'WORKBENCH_ACCOUNT_SKILL_CATALOG_93a7',
  skillBodyMarker = 'WORKBENCH_ACCOUNT_SKILL_BODY_7c18',
  skillName = 'workbench-account-fixture',
  skillRequests = []
const pluginRequests = []
const pluginId = 'workbench-fixture@workbench-local'
const mainFailureStages = []
const alive = (pid) => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    if (error.code === 'ESRCH') return false
    throw error
  }
}
try {
  assert(!(steer && tools), 'STEER_AND_TOOLS_ARE_SEPARATE_PROBES')
  assert(!(plugins && (steer || tools || skills || goal)), 'PLUGINS_ARE_A_SEPARATE_PROBE')
  assert(!(goal && (steer || tools || skills)), 'GOAL_IS_A_SEPARATE_PROBE')
  mkdirSync(userData, { mode: 0o700 })
  mkdirSync(join(root, 'documents'))
  if (tools) {
    mkdirSync(workspace)
    writeFileSync(join(workspace, 'notes.txt'), 'before\n')
    for (const args of [
      ['init', '--quiet'],
      ['add', 'notes.txt'],
      [
        '-c',
        'user.name=Fixture',
        '-c',
        'user.email=fixture@invalid',
        'commit',
        '--quiet',
        '-m',
        'fixture'
      ]
    ])
      execFileSync('git', args, { cwd: workspace, stdio: 'pipe' })
  }
  const nativeBinary = binaryPath()
  report.runtimeVersion = execFileSync(nativeBinary, ['--version'], { encoding: 'utf8' }).trim()
  assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
  const entry = join(root, 'production.ts'),
    names = [
      'TaskService',
      'ThreadOwnerStore',
      'NativeThreadHost',
      'NativeCreation',
      'ExecutionIdentity',
      'ModelCatalogService',
      'DesktopTaskProof',
      'DesktopGenerationProof',
      'DesktopCredentialProof',
      'NativeRequestHoldProof',
      'GenerationLifecycle',
      'GenerationClosure'
    ]
  writeFileSync(
    entry,
    names
      .map((name) => `export * from ${JSON.stringify(mainModuleSource(desktop, name))};`)
      .join('\n')
  )
  await build({
    entryPoints: [entry],
    outfile: output,
    bundle: true,
    platform: 'node',
    format: 'cjs',
    logLevel: 'silent'
  })
  fixture = await createEnterpriseNativeChatFixture({
    production: createRequire(import.meta.url)(output),
    root: join(root, 'authority'),
    profileRoot: userData,
    nativeBinary,
    helperPath: join(desktop, 'resources/enterprise-native/credential-helper.mjs'),
    nodeExecutable: process.execPath,
    // The fixture's unused service never writes owner data. Production Main owns encryption.
    codec: {
      isEncryptionAvailable: () => true,
      encryptString: (value) => Buffer.from(value),
      decryptString: (value) => value.toString()
    },
    multiTurn: true,
    steerProbe: steer,
    goalProbe: goal,
    goalGeneration: goalRound,
    ...(tools ? { workbenchTools: { cwd: workspace } } : {}),
    workbenchMcp: plugins,
    enableDesktopLogin: true,
    ...(plugins
      ? {
          verifyProviderBody: (body, generation) => {
            const names = (body.tools ?? []).map((tool) => tool.name ?? '')
            const pluginTool = names.some((name) => name.includes('workbench_plugin'))
            const accountTool = names.some((name) => name.includes('workbench_account'))
            assert.equal(pluginTool, generation !== 2, 'PLUGIN_ENABLEMENT_NOT_REFRESHED')
            assert.equal(accountTool, generation !== 2, 'ACCOUNT_MCP_ENABLEMENT_NOT_REFRESHED')
            assert(
              JSON.stringify(body).includes('WORKBENCH_PLUGIN_SKILL_CATALOG'),
              'PLUGIN_SKILL_MISSING'
            )
            const toolResults = (body.input ?? [])
              .filter((item) => item.type?.endsWith('_call_output'))
              .map((item) => ({ type: item.type, output: item.output }))
            pluginRequests.push({ generation, pluginTool, accountTool, toolResults })
          }
        }
      : {}),
    ...(skills
      ? {
          verifyProviderBody: (body, generation) => {
            const text = JSON.stringify(body)
            skillRequests.push({
              generation,
              catalogVisible: text.includes(skillCatalogMarker),
              bodyVisible: text.includes(skillBodyMarker),
              catalogMessages: (body.input ?? [])
                .filter((entry) => JSON.stringify(entry).includes(skillCatalogMarker))
                .map((entry) => ({ role: entry.role, type: entry.type }))
            })
            if (generation === 1)
              assert(text.includes(skillCatalogMarker), 'ACCOUNT_SKILL_NOT_IN_NATIVE_PROMPT')
            if (generation === 1)
              assert(text.includes(skillBodyMarker), 'EXPLICIT_SKILL_BODY_NOT_IN_NATIVE_PROMPT')
            const catalogBlocks = skillRequests
              .at(-1)
              .catalogMessages.filter((entry) => entry.role === 'developer').length
            // Native history keeps the old catalog/body. Only a re-enabled catalog adds a new block.
            assert.equal(catalogBlocks, generation === 3 ? 2 : 1, 'SKILL_ENABLEMENT_NOT_REFRESHED')
          }
        }
      : {}),
    readOwners: async () => {
      assert(application, 'PRODUCTION_MAIN_NOT_STARTED')
      return application.evaluate(
        async ({ safeStorage }, args) => {
          const require = process.getBuiltinModule('node:module').createRequire(args.module)
          const { ThreadOwnerStore } = require(args.module)
          return new ThreadOwnerStore(args.userData, safeStorage).read()
        },
        { module: output, userData }
      )
    }
  })
  application = await _electron.launch({
    executablePath: electronExecutable,
    args: ['.'],
    cwd: desktop,
    env: {
      ...process.env,
      ...fixture.desktopLaunchEnvironment(),
      ELECTRON_RUN_AS_NODE: '',
      DASWORK_E2E_USER_DATA_DIR: userData,
      DASWORK_E2E_DOCUMENTS_DIR: join(root, 'documents')
    },
    timeout: 40_000
  })
  application.process().stderr?.on('data', (bytes) => {
    for (const line of bytes.toString('utf8').split('\n'))
      if (
        /^\[workbench-(native|task|activity)\] [A-Z_]+_FAILED$/.test(line) &&
        mainFailureStages.length < 32
      )
        mainFailureStages.push(line)
  })
  const page = await application.firstWindow(),
    errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.getByLabel('账号', { exact: true }).fill('integration.employee')
  await page.getByLabel('密码', { exact: true }).fill('fixture-login-only')
  await page.getByRole('button', { name: '登录', exact: true }).click()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  await expect(page.locator('[data-slot="codex-sidebar"]')).toBeVisible()
  await expect(page.getByRole('button', { name: '插件', exact: true })).toBeVisible()
  await expect(page.getByText('企业聊天', { exact: true })).toHaveCount(0)
  await expect(page.getByText('企业模型', { exact: true })).toHaveCount(0)
  if (plugins) {
    const marketplace = join(root, 'marketplace')
    const packageRoot = join(marketplace, 'plugins', 'workbench-fixture')
    mkdirSync(join(marketplace, '.agents/plugins'), { recursive: true })
    mkdirSync(join(packageRoot, '.codex-plugin'), { recursive: true })
    mkdirSync(join(packageRoot, 'skills/probe'), { recursive: true })
    writeFileSync(
      join(marketplace, '.agents/plugins/marketplace.json'),
      JSON.stringify({
        name: 'workbench-local',
        plugins: [
          {
            name: 'workbench-fixture',
            source: { source: 'local', path: './plugins/workbench-fixture' }
          }
        ]
      })
    )
    writeFileSync(
      join(packageRoot, '.codex-plugin/plugin.json'),
      JSON.stringify({ name: 'workbench-fixture', description: 'Disposable workbench MCP fixture' })
    )
    writeFileSync(
      join(packageRoot, 'skills/probe/SKILL.md'),
      '---\nname: workbench-plugin-probe\ndescription: WORKBENCH_PLUGIN_SKILL_CATALOG\n---\n\nDisposable plugin skill.\n'
    )
    const server = join(root, 'mcp-fixture.mjs')
    writeFileSync(
      server,
      `import { createInterface } from 'node:readline';
const marker = process.argv[2];
const lines = createInterface({ input: process.stdin });
lines.on('line', line => {
  const request = JSON.parse(line);
  if (!('id' in request)) return;
  let result = {};
  if (request.method === 'initialize') result = { protocolVersion: request.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: marker, version: '1' } };
  if (request.method === 'tools/list') result = { tools: [{ name: 'probe', description: 'Disposable workbench probe', inputSchema: { type: 'object', properties: {} }, annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false } }] };
  if (request.method === 'tools/call') result = { content: [{ type: 'text', text: 'MCP_RESULT_' + marker }] };
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: request.id, result }) + '\\n');
});
`
    )
    writeFileSync(
      join(packageRoot, '.mcp.json'),
      JSON.stringify({
        mcpServers: {
          workbench_plugin: { command: process.execPath, args: [server, 'workbench_plugin'] }
        }
      })
    )
    await page.evaluate(
      async ({ marketplace, pluginId, server, node }) => {
        await window.desktopApp.plugins.addMarketplace({ version: 1, source: marketplace })
        await window.desktopApp.plugins.installPlugin({
          version: 1,
          plugin: { id: pluginId, marketplaceId: 'workbench-local' }
        })
        await window.desktopApp.plugins.upsertMcpServer({
          version: 1,
          displayName: 'workbench_account',
          server: { transport: 'stdio', command: node, args: [server, 'workbench_account'] }
        })
      },
      { marketplace, pluginId, server, node: process.execPath }
    )
    report.checks.push({
      installedAccountPluginThroughWhitelist: true,
      configuredAccountMcpThroughWhitelist: true
    })
  }
  if (skills) {
    const accounts = readdirSync(join(userData, 'accounts')).filter((name) =>
      /^[a-f0-9]{64}$/.test(name)
    )
    assert.equal(accounts.length, 1, 'ISOLATED_ACCOUNT_PROFILE_MISSING')
    const directory = join(userData, 'accounts', accounts[0], 'codex/skills', skillName)
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    skillPath = join(directory, 'SKILL.md')
    writeFileSync(
      skillPath,
      `---\nname: ${skillName}\ndescription: ${skillCatalogMarker}\n---\n\n${skillBodyMarker}\nUse the original workbench.\n`,
      { mode: 0o600 }
    )
    const state = await page.evaluate(async () =>
      window.desktopApp.plugins.getSnapshot({
        version: 1,
        sections: ['skills'],
        forceRefresh: true,
        includePluginDetails: false
      })
    )
    assert(
      state.snapshot.skills.some((skill) => skill.id === skillPath && skill.enabled),
      'ACCOUNT_SKILL_NOT_IN_PLUGIN_CENTER'
    )
  }
  if (tools) {
    await page.evaluate(
      (path) =>
        window.desktopApp.projects.createLocalProject({
          name: '隔离工作区验收',
          sourceRoots: [path]
        }),
      workspace
    )
    await expect(page.locator('[data-slot="composer-project-card"]')).toContainText(
      '隔离工作区验收'
    )
  }
  await page.locator('[data-slot="model-selector-trigger"]').click()
  await page
    .locator('[data-slot="model-selector-item"]')
    .filter({ hasText: '隔离联调模型' })
    .click()
  await expect(page.locator('[data-slot="model-selector-trigger"]')).toContainText('隔离联调模型')
  const composer = page.locator('.aui-composer-input [contenteditable="true"]')
  let permanent
  for (let round = 1; round <= 3; round++) {
    if (plugins && round > 1) {
      await page.evaluate(
        async ({ pluginId, enabled }) => {
          await window.desktopApp.plugins.setPluginEnabled({
            version: 1,
            plugin: { id: pluginId },
            enabled
          })
          await window.desktopApp.plugins.setMcpServerEnabled({
            version: 1,
            server: { id: 'workbench_account' },
            enabled
          })
        },
        { pluginId, enabled: round === 3 }
      )
    }
    if (skills && round > 1) {
      const enabled = round === 3
      await page.evaluate(
        async ({ path, enabled }) =>
          window.desktopApp.plugins.setSkillEnabled({ version: 1, skill: { id: path }, enabled }),
        { path: skillPath, enabled }
      )
      report.checks.push({ round, accountSkillEnabled: enabled })
    }
    await expect(composer).toBeEditable()
    if (goal && round === goalRound) {
      await composer.fill('/goal')
      await page.getByRole('option').filter({ hasText: '设置要持续追求的目标' }).click()
    }
    await composer.fill(
      round === 1
        ? `${skills ? `:skill[${skillName}]{name=${encodeURIComponent(skillPath)}}\n` : ''}联调第一行\n\n第二行`
        : '原工作台明确追问 ' + round
    )
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    if (tools && round === 1) {
      const panel = page.locator('[data-slot="server-request-panel"]')
      await expect(panel).toContainText('是否允许执行以下命令？', { timeout: 20_000 })
      await expect(panel).toContainText('command-marker.txt')
      const evidencePath = process.env.DASWORK_WORKBENCH_EVIDENCE_PATH
      if (evidencePath)
        await page.screenshot({ path: evidencePath.replace(/\.png$/, '-approval.png') })
      await panel.getByRole('button', { name: '允许一次', exact: true }).click()
      await expect
        .poll(() =>
          existsSync(join(workspace, 'command-marker.txt'))
            ? readFileSync(join(workspace, 'command-marker.txt'), 'utf8')
            : 'MISSING'
        )
        .toBe('WORKBENCH_COMMAND_APPROVED\n')
      report.checks.push({
        originalCommandApprovalAcceptedOnce: true,
        commandRanInOwnedWorkspace: true
      })
    }
    if (steer && round === 1) {
      try {
        await expect
          .poll(async () => (await fixture.observe()).stats.upstreamCalls, { timeout: 20_000 })
          .toBe(1)
        await composer.fill('Main native steer addition')
        await page.getByRole('button', { name: '将追问加入队列', exact: true }).click()
        // Keep a second row visible so the original queue's live status remains mounted.
        // The success announcement follows the actual IPC reply, unlike optimistic removal.
        await composer.fill('Delete this queued draft before it is sent')
        await page.getByRole('button', { name: '将追问加入队列', exact: true }).click()
        await page.getByRole('button', { name: '引导第 1 条排队消息', exact: true }).click()
        await expect(
          page.locator('[data-slot="queued-follow-up-list"] [role="status"]')
        ).toHaveText('正在用这条消息引导当前任务。', { timeout: 10_000 })
        await page.getByRole('button', { name: '删除第 1 条排队消息', exact: true }).click()
        report.checks.push({
          originalComposerQueueSteeredThroughVisibleButton: true,
          rpcReplyObservedThroughOriginalLiveStatus: true,
          extraQueuedDraftDeletedWithoutSending: true
        })
      } finally {
        fixture.releaseSteerResponse()
      }
    }
    await expect
      .poll(
        async () => {
          const state = await fixture.observe()
          return (
            state.workflowCount === round &&
            state.nativeState === 'COMPLETED' &&
            state.closures.length === round &&
            state.closures.every((entry) => entry.receipt?.state === 'ACCEPTED')
          )
        },
        { timeout: 60_000, message: `original App round ${round}` }
      )
      .toBe(true)
    const observed = await fixture.observe()
    assert.deepEqual(observed.failures, [])
    assert.equal(observed.stats.taskPosts, 1)
    assert.equal(observed.stats.preparationPosts, round)
    assert.equal(observed.stats.issuePosts, round)
    assert.equal(observed.stats.claimPosts, round)
    const extraRequests = goal
      ? round >= goalRound
        ? 2
        : 0
      : Number(steer) + (tools || plugins ? 2 : 0)
    assert.equal(observed.stats.nativePosts, round + extraRequests)
    assert.equal(observed.stats.confirmationPosts, round + extraRequests)
    assert.equal(observed.activityEvidence.profile, 'MAIN_NATIVE_WORKBENCH_ACTIVITY_V2')
    assert.equal(observed.journalContainsKey, false)
    if (steer && round === 1) {
      await expect(page.locator('[data-slot="queued-follow-up-list"]')).toHaveCount(0)
      await expect(
        page.getByText('Main native steer addition', { exact: true }).first()
      ).toBeVisible()
    }
    if (goal && round === goalRound) {
      const goalExecution = await application.evaluate(
        async ({ safeStorage }, args) => {
          const { ThreadOwnerStore } = process
            .getBuiltinModule('node:module')
            .createRequire(args.module)(args.module)
          const owner = (await new ThreadOwnerStore(args.userData, safeStorage).read())[0]
          const execution = owner.nativeTurns.at(-1)
          return {
            workflows: owner.chatWorkflow ? 1 : 0,
            executions: owner.nativeTurns.length,
            turnIds: execution.goalTurns?.map((entry) => entry.id),
            historyIds: execution.goalSnapshots?.map((entry) => entry.activity.nativeTurnId),
            mode: execution.intent.executionMode
          }
        },
        { module: output, userData }
      )
      assert.equal(goalExecution.mode, 'GOAL')
      assert.equal(goalExecution.executions, round)
      assert.equal(goalExecution.turnIds.length, 2)
      assert.deepEqual(goalExecution.turnIds, goalExecution.historyIds)
      report.checks.push({
        oneGoalGeneration: true,
        generation: round,
        actualAutomaticTurns: goalExecution.turnIds.length,
        credentialIssues: observed.stats.issuePosts,
        credentialClaims: observed.stats.claimPosts,
        modelRequests: observed.stats.nativePosts
      })
    }
    if (tools && round === 1) {
      report.privateLayout = await application.evaluate(
        async ({ safeStorage }, args) => {
          const require = process.getBuiltinModule('node:module').createRequire(args.module)
          const { ThreadOwnerStore, nativeCreationConfig } = require(args.module)
          const { readFile, lstat } = require('node:fs/promises')
          const { join } = require('node:path')
          const { isDeepStrictEqual } = require('node:util')
          const { parse } = process
            .getBuiltinModule('node:module')
            .createRequire(join(args.desktop, 'package.json'))('smol-toml')
          const owner = (await new ThreadOwnerStore(args.userData, safeStorage).read())[0]
          const owned = join(args.userData, 'enterprise/native-creations', owner.operationId)
          const configPath = join(owned, 'codex/config.toml')
          const content = await readFile(configPath, 'utf8')
          const expected = nativeCreationConfig(owner.bootstrap, {
            helperPath: join(args.desktop, 'resources/enterprise-native/credential-helper.mjs')
          })
          const actualConfig = parse(content),
            expectedConfig = parse(expected)
          return {
            exactConfig: content === expected,
            sameSemanticConfig: isDeepStrictEqual(actualConfig, expectedConfig),
            knownSettingsUnchanged: Object.fromEntries(
              Object.keys(expectedConfig).map((key) => [
                key,
                isDeepStrictEqual(actualConfig[key], expectedConfig[key])
              ])
            ),
            hasAdditionalConfig: Object.keys(actualConfig).some((key) => !(key in expectedConfig)),
            modes: await Promise.all(
              ['', 'codex', 'workspace', 'home', 'codex/config.toml'].map(async (path) =>
                ((await lstat(join(owned, path))).mode & 0o777).toString(8)
              )
            )
          }
        },
        { module: output, userData, desktop }
      )
      assert(report.privateLayout.exactConfig, 'PRIVATE_NATIVE_CONFIG_CHANGED')
      assert(observed.activitySnapshot.items.some((item) => item.type === 'commandExecution'))
      assert(observed.activitySnapshot.items.some((item) => item.type === 'fileChange'))
      assert.equal(readFileSync(join(workspace, 'notes.txt'), 'utf8'), 'after from workbench\n')
      const card = page.locator('[data-slot="turn-diff-entry-unit"]')
      await expect(card.getByRole('button', { name: '审核', exact: true })).toBeVisible()
      await card.getByRole('button', { name: '撤销', exact: true }).click()
      await expect.poll(() => readFileSync(join(workspace, 'notes.txt'), 'utf8')).toBe('before\n')
      await card.getByRole('button', { name: '重新应用', exact: true }).click()
      await expect
        .poll(() => readFileSync(join(workspace, 'notes.txt'), 'utf8'))
        .toBe('after from workbench\n')
      report.checks.push({
        originalPatchReviewAvailable: true,
        nativePatchUndoneAndReapplied: true
      })
    }
    const identity = { task: observed.serverTaskId, thread: observed.nativeThreadId }
    if (permanent) assert.deepEqual(identity, permanent)
    else permanent = identity
    for (let previous = 1; previous <= round; previous++)
      await expect(
        page.getByText('fixture-answer-round-' + previous, { exact: true }).first()
      ).toBeVisible()
    ownedPids = observed.nativePids
    report.completedTurns = round
    report.checks.push({
      round,
      sameTaskAndThread: true,
      originalAppStreamVisible: true,
      acceptedClosure: true
    })
  }
  assert.deepEqual(errors, [])
  const evidencePath = process.env.DASWORK_WORKBENCH_EVIDENCE_PATH
  if (evidencePath) await page.screenshot({ path: evidencePath })
  const before = (await fixture.observe()).stats
  await page.reload()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  assert.deepEqual((await fixture.observe()).stats, before, 'RELOAD_CREATED_MODEL_EFFECTS')
  report.checks.push({
    loginToOriginalWorkbench: true,
    backendModelSelectedInOriginalSelector: true,
    reloadCreatedNoModelEffects: true
  })
  report.stats = before
  if (skills) report.skillRequests = skillRequests
  if (plugins) report.pluginRequests = pluginRequests
} catch (error) {
  report.failures.push(error instanceof Error ? error.message : String(error))
  if (fixture && application) {
    const observed = await fixture.observe().catch(() => undefined)
    if (observed) {
      ownedPids = observed.nativePids
      report.diagnostic = {
        mainFailureStages,
        stats: observed.stats,
        fixtureFailures: observed.failures,
        nativeState: observed.nativeState,
        activitySnapshotAvailable: Boolean(observed.activitySnapshot)
      }
    }
    report.rendererText = (
      (await application
        .windows()[0]
        ?.locator('body')
        .innerText()
        .catch(() => '')) ?? ''
    ).slice(0, 5000)
  }
} finally {
  if (application) await application.close().catch(() => undefined)
  if (fixture) await fixture.shutdown().catch((error) => report.failures.push(error.message))
  for (const pid of ownedPids)
    if (alive(pid)) report.failures.push('ORIGINAL_NATIVE_PROCESS_STILL_LIVE')
  report.resourcesClosed = !ownedPids.some(alive)
  rmSync(root, { recursive: true, force: true })
}
console.log(JSON.stringify(report, null, 2))
if (report.failures.length) process.exitCode = 1
