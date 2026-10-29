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
import { createWorkbenchNativeChatFixture } from './fixtures/workbench-native-chat-fixture.mjs'
import { createWorkbenchNativeJavaFixture } from './fixtures/workbench-native-java-fixture.mjs'
import {
  executionEffects,
  verifyWorkbenchColdRestart,
  verifyWorkbenchJavaRefusal,
  verifyWorkbenchTerminal
} from './fixtures/workbench-native-assertions.mjs'
import protocolManifest from '../vendors/codex-app-server-client/protocol-manifest.json' with { type: 'json' }
import { verifyWorkbenchGitCommit } from './fixtures/workbench-git-commit-assertions.mjs'
import { verifyWorkbenchActiveRestart } from './fixtures/workbench-active-recovery-assertions.mjs'
import { verifyWorkbenchConcurrent } from './fixtures/workbench-concurrent-assertions.mjs'
import {
  verifyWorkbenchAuthenticationFailure,
  verifyWorkbenchServerLogout
} from './fixtures/workbench-termination-assertions.mjs'

/* eslint-disable @typescript-eslint/explicit-function-return-type -- Explicit local network fixture; the complete production Electron entry is unchanged. */
const desktop = resolve(dirname(fileURLToPath(import.meta.url)), '..'),
  javaControl = process.env.DASWORK_NATIVE_CHAT_JAVA_CONFIG
    ? JSON.parse(readFileSync(process.env.DASWORK_NATIVE_CHAT_JAVA_CONFIG, 'utf8'))
    : undefined,
  javaRefusal = process.argv.includes('--java-refusal'),
  javaPositive = process.argv.includes('--java-positive'),
  javaEntries = process.argv.includes('--java-entries'),
  javaRotation = process.argv.includes('--java-rotation'),
  javaRotationChain = process.argv.includes('--java-rotation-chain'),
  coldRestart = process.argv.includes('--cold-restart'),
  activeRestart = process.argv.includes('--active-restart'),
  concurrentTasks = process.argv.includes('--concurrent'),
  authenticationFailure = process.argv.includes('--authentication-failure'),
  serverLogout = process.argv.includes('--server-logout'),
  scenarioIndex = process.argv.indexOf('--scenario'),
  scenario =
    javaControl?.scenario ?? (scenarioIndex >= 0 ? process.argv[scenarioIndex + 1] : 'success'),
  gitCommit = process.argv.includes('--git-commit'),
  singleProbe =
    !javaEntries &&
    (gitCommit || javaRefusal || javaPositive || Boolean(javaControl) || scenarioIndex >= 0),
  steer = process.argv.includes('--steer'),
  queuedFollowUp = process.argv.includes('--queued-follow-up'),
  goal = process.argv.includes('--goal') || process.argv.includes('--goal-existing'),
  goalRound = process.argv.includes('--goal-existing') ? 2 : 1,
  autoCompact = process.argv.includes('--auto-compact'),
  tools = process.argv.includes('--tools') || autoCompact,
  skills = process.argv.includes('--skills'),
  longTool = process.argv.includes('--long-tool'),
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
    scenario,
    javaRefusal,
    javaPositive,
    javaEntries,
    javaRotation,
    javaRotationChain,
    coldRestartProbe: coldRestart,
    activeRestartProbe: activeRestart,
    concurrentTaskProbe: concurrentTasks,
    gitCommitProbe: gitCommit,
    scenarios: [],
    steerProbe: steer,
    queuedFollowUpProbe: queuedFollowUp,
    goalProbe: goal,
    ...(goal ? { goalRound } : {}),
    toolsProbe: tools,
    autoCompactProbe: autoCompact,
    skillsProbe: skills,
    pluginsProbe: plugins,
    longToolProbe: longTool,
    checks: [],
    ownerSnapshotReadRetries: 0,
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
const longToolObservation = join(workspace, 'long-tool-observation.json')
const pluginId = 'workbench-fixture@workbench-local'
const mainFailureStages = []
const mainFailureObservations = []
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
  assert(
    !singleProbe || !(steer || queuedFollowUp || tools || skills || plugins || goal),
    'TERMINAL_SCENARIOS_ARE_SEPARATE_PROBES'
  )
  assert(
    !javaRefusal || process.env.DASWORK_NATIVE_JAVA_CONFIG,
    'JAVA_REFUSAL_REQUIRES_ACTUAL_JAVA_CONFIGURATION'
  )
  assert(!javaPositive || process.env.DASWORK_NATIVE_JAVA_CONFIG, 'JAVA_POSITIVE_REQUIRES_JAVA')
  assert(!activeRestart || javaEntries, 'ACTIVE_RESTART_REQUIRES_ACTUAL_V2_EMPLOYEE_CHAIN')
  assert(
    !concurrentTasks || (javaEntries && !activeRestart),
    'CONCURRENT_REQUIRES_SEPARATE_V2_EMPLOYEE_CHAIN'
  )
  assert(
    !javaEntries || (javaPositive && !gitCommit && !javaRotation && !javaControl),
    'JAVA_ENTRIES_REQUIRE_SEPARATE_V2_EMPLOYEE_CHAIN'
  )
  assert(!(javaRefusal && javaPositive), 'JAVA_MODES_ARE_EXCLUSIVE')
  assert(!javaRotation || javaPositive, 'JAVA_ROTATION_REQUIRES_POSITIVE_CHAIN')
  assert(!javaRotationChain || javaRotation, 'JAVA_ROTATION_CHAIN_REQUIRES_ROTATION')
  assert(!(steer && tools), 'STEER_AND_TOOLS_ARE_SEPARATE_PROBES')
  assert(!(plugins && (steer || tools || skills || goal)), 'PLUGINS_ARE_A_SEPARATE_PROBE')
  assert(!(goal && (steer || tools || skills)), 'GOAL_IS_A_SEPARATE_PROBE')
  assert(
    !queuedFollowUp || !(steer || tools || skills || plugins || goal),
    'QUEUED_FOLLOW_UP_IS_A_SEPARATE_PROBE'
  )
  mkdirSync(userData, { mode: 0o700 })
  mkdirSync(join(root, 'documents'))
  if (tools || longTool || gitCommit) {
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
  if (longTool) {
    writeFileSync(
      join(workspace, 'long-tool.mjs'),
      `#!${process.execPath}
import { writeFileSync } from 'node:fs';
const startedAt = new Date().toISOString(), monotonic = performance.now(), progress = [];
const save = state => writeFileSync('long-tool-observation.json', JSON.stringify({ state, startedAt, finishedAt: state === 'DONE' ? new Date().toISOString() : undefined, durationMillis: performance.now() - monotonic, progress }));
save('RUNNING');
console.log('LONG_TOOL_STARTED');
const timer = setInterval(() => { progress.push(performance.now() - monotonic); save('RUNNING'); console.log('LONG_TOOL_ELAPSED ' + Math.floor(progress.at(-1) / 1000)); }, 30000);
try { await new Promise(done => setTimeout(done, 301000)); } finally { clearInterval(timer); }
save('DONE');
console.log('LONG_TOOL_DONE');
`,
      { mode: 0o700 }
    )
  }
  const nativeBinary = binaryPath()
  report.runtimeVersion = execFileSync(nativeBinary, ['--version'], { encoding: 'utf8' }).trim()
  assert.equal(report.runtimeVersion, `codex-cli ${protocolManifest.schemaGenerator.version}`)
  const entry = join(root, 'production.ts'),
    names = [
      'ThreadOwnerStore',
      'NativeCreation',
      'ExecutionIdentity',
      'DesktopTaskProof',
      'DesktopGenerationProof',
      'DesktopCredentialProof',
      'DesktopCredentialCleanupProof',
      'NativeRequestHoldProof',
      'GenerationLifecycle',
      'GenerationClosure'
    ]
  writeFileSync(
    entry,
    names
      .map((name) => `export * from ${JSON.stringify(mainModuleSource(desktop, name))};`)
      .concat(
        `export { readWorkbenchOwnerSnapshot } from ${JSON.stringify(join(desktop, 'scripts/fixtures/workbench-owner-snapshot.mjs'))};`
      )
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
  const readOwners = async () => {
    assert(application, 'PRODUCTION_MAIN_NOT_STARTED')
    const snapshot = await application.evaluate(
      async ({ safeStorage }, args) => {
        const { ThreadOwnerStore, readWorkbenchOwnerSnapshot } = process
          .getBuiltinModule('node:module')
          .createRequire(args.module)(args.module)
        return readWorkbenchOwnerSnapshot(() =>
          new ThreadOwnerStore(args.userData, safeStorage).read()
        )
      },
      { module: output, userData }
    )
    report.ownerSnapshotReadRetries += snapshot.retries
    return snapshot.owners
  }
  fixture =
    javaRefusal || javaPositive
      ? await createWorkbenchNativeJavaFixture({
          root: join(root, 'authority'),
          nativeBinary,
          readOwners,
          config: JSON.parse(readFileSync(process.env.DASWORK_NATIVE_JAVA_CONFIG, 'utf8'))
        })
      : await createWorkbenchNativeChatFixture({
          production: createRequire(import.meta.url)(output),
          root: join(root, 'authority'),
          nativeBinary,
          multiTurn: !singleProbe,
          scenario,
          javaControl,
          steerProbe: steer,
          queuedFollowUp,
          goalProbe: goal,
          goalGeneration: goalRound,
          ...(tools ? { workbenchTools: { cwd: workspace } } : {}),
          autoCompact,
          workbenchMcp: plugins,
          enableDesktopLogin: true,
          ...(gitCommit
            ? {
                responseText: 'Update notes',
                verifyProviderBody: (body) => {
                  const names = (body.tools ?? [])
                    .flatMap((tool) => [
                      tool.name,
                      ...(tool.tools ?? []).map((entry) => entry.name)
                    ])
                    .filter(Boolean)
                  for (const name of ['exec_command', 'write_stdin', 'apply_patch', 'view_image'])
                    assert(!names.includes(name), `GIT_NATIVE_TOOL_EXPOSED:${name}`)
                  report.gitProviderTools = names
                  assert(
                    JSON.stringify(body).includes('Generate one concise Git commit subject'),
                    'GIT_PROMPT_MISSING'
                  )
                }
              }
            : {}),
          ...(plugins
            ? {
                verifyProviderBody: (body, generation) => {
                  const names = (body.tools ?? []).map((tool) => tool.name ?? '')
                  const pluginTool = names.some((name) => name.includes('workbench_plugin'))
                  const accountTool = names.some((name) => name.includes('workbench_account'))
                  assert.equal(pluginTool, generation !== 2, 'PLUGIN_ENABLEMENT_NOT_REFRESHED')
                  assert.equal(
                    accountTool,
                    generation !== 2,
                    'ACCOUNT_MCP_ENABLEMENT_NOT_REFRESHED'
                  )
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
                    assert(
                      text.includes(skillBodyMarker),
                      'EXPLICIT_SKILL_BODY_NOT_IN_NATIVE_PROMPT'
                    )
                  const catalogBlocks = skillRequests
                    .at(-1)
                    .catalogMessages.filter((entry) => entry.role === 'developer').length
                  // Native history keeps the old catalog/body. Only a re-enabled catalog adds a new block.
                  assert.equal(
                    catalogBlocks,
                    generation === 3 ? 2 : 1,
                    'SKILL_ENABLEMENT_NOT_REFRESHED'
                  )
                }
              }
            : {}),
          readOwners
        })
  if (javaControl || javaRefusal || javaPositive) {
    report.scope =
      'complete-production-workbench-native-java-http-pg-with-explicit-login-and-inference-fixtures'
    report.limitations = [
      'Complete production Main, preload and original App run without replacing IPC handlers. Login bearer transport is a fixture; signed task/preparation/lifecycle services and PostgreSQL are actual Java.',
      javaRefusal
        ? 'Actual native LiteLLM key management rejects the enterprise Key. No claim, inference, successful enterprise entitlement or CNY acceptance is claimed. The proxy holds the committed refusal until the original visible Stop button is used.'
        : javaPositive
          ? 'Actual Java bootstrap, credentials, holds and native TLS gateway are used. Authentication, creation/catalog, supplier responses and CNY review are explicit local fixtures; no formal enterprise or supplier CNY acceptance is claimed.'
          : 'Bootstrap, credentials, holds, TLS gateway and Provider are local fixtures. Actual Java closure must reject their unavailable provenance; no business execution or paid budget acceptance is claimed.',
      'No independent process attestation, production CA deployment or public release gate is claimed.'
    ]
  }
  const launchApplication = async () => {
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
          /^\[workbench-(native|task|activity)\] [A-Z0-9_]+_FAILED$/.test(line) &&
          mainFailureStages.length < 32
        ) {
          mainFailureStages.push(line)
          mainFailureObservations.push({ observedAt: new Date().toISOString(), stage: line })
        }
    })
    return application
  }
  await launchApplication()
  let page = await application.firstWindow()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  const login = async () => {
    await page
      .getByLabel('账号', { exact: true })
      .fill(
        javaControl?.session.user.login ??
          (javaRefusal || javaPositive
            ? JSON.parse(readFileSync(process.env.DASWORK_NATIVE_JAVA_CONFIG, 'utf8')).session.user
                .login
            : 'integration.employee')
      )
    await page.getByLabel('密码', { exact: true }).fill('fixture-login-only')
    await page.getByRole('button', { name: '登录', exact: true }).click()
  }
  await login()
  await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible({
    timeout: 30_000
  })
  await expect(page.locator('[data-slot="codex-sidebar"]')).toBeVisible()
  assert.equal(
    await page.evaluate(() =>
      ['enterpriseChat', 'enterpriseCatalog', 'enterpriseTasks'].every(
        (name) => !(name in window.desktopApp)
      )
    ),
    true,
    'LEGACY_PUBLIC_BRIDGE_STILL_EXPOSED'
  )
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
import { existsSync, writeFileSync } from 'node:fs';
const marker = process.argv[2];
const lines = createInterface({ input: process.stdin });
lines.on('line', async line => {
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
          workbench_plugin: {
            command: process.execPath,
            args: [server, 'workbench_plugin']
          }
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
  if (tools || longTool || gitCommit) {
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
  const modelItems = page.locator('[data-slot="model-selector-item"]')
  if (javaControl || javaRefusal || javaPositive) await modelItems.first().click()
  else {
    await modelItems.filter({ hasText: '隔离联调模型' }).click()
    await expect(page.locator('[data-slot="model-selector-trigger"]')).toContainText('隔离联调模型')
  }
  const composer = page.locator('.aui-composer-input [contenteditable="true"]')
  let permanent
  if (concurrentTasks) await verifyWorkbenchConcurrent({ page, fixture, readOwners, report })
  if (authenticationFailure) await verifyWorkbenchAuthenticationFailure({ page, fixture, report })
  if (serverLogout) await verifyWorkbenchServerLogout({ page, fixture, report })
  if (activeRestart) {
    await composer.fill('Main active recovery original request')
    await page.getByRole('button', { name: '发送消息', exact: true }).click()
    await verifyWorkbenchActiveRestart({
      page,
      application,
      fixture,
      readOwners,
      login,
      report,
      relaunch: async () => {
        await launchApplication()
        page = await application.firstWindow()
        page.on('pageerror', (error) => errors.push(error.message))
        return { application, page }
      }
    })
  }
  if (gitCommit)
    await verifyWorkbenchGitCommit({
      page,
      application,
      fixture,
      readOwners,
      workspace,
      report,
      relaunch: async () => {
        await launchApplication()
        page = await application.firstWindow()
        page.on('pageerror', (error) => errors.push(error.message))
        return { application, page }
      }
    })
  for (
    let round = 1;
    !gitCommit &&
    !activeRestart &&
    !concurrentTasks &&
    !authenticationFailure &&
    !serverLogout &&
    round <= 3;
    round++
  ) {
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
    if (singleProbe) {
      if (javaPositive) {
        if (javaRotation) {
          const startDeadline = Date.now() + 60_000
          let started = false
          while (Date.now() < startDeadline) {
            const current = await fixture.observe()
            assert.deepEqual(mainFailureStages, [], 'JAVA_ROTATION_MAIN_START_FAILED')
            if (current.nativeTurns.length === 1) {
              started = true
              break
            }
            await new Promise((resolve) => setTimeout(resolve, 250))
          }
          assert(started, 'JAVA_ROTATION_NATIVE_TURN_NOT_STARTED')
          const panel = page.locator('[data-slot="server-request-panel"]')
          for (let ordinal = 0; ordinal < (javaRotationChain ? 2 : 1); ordinal++) {
            const approvalDeadline = Date.now() + 370_000
            let approvalReady = false
            while (Date.now() < approvalDeadline) {
              assert.deepEqual(mainFailureStages, [], 'JAVA_ROTATION_MAIN_STOPPED_BEFORE_APPROVAL')
              if (await panel.count()) {
                approvalReady = (await panel.innerText()).includes('是否允许执行以下命令？')
                if (approvalReady) break
              }
              await new Promise((resolve) => setTimeout(resolve, 250))
            }
            assert(approvalReady, 'JAVA_ROTATION_APPROVAL_NOT_REACHED')
            await expect(panel).toContainText('NATIVE_ROTATION_TOOL_OK')
            await panel.getByRole('button', { name: '允许一次', exact: true }).click()
            await expect(panel).toHaveCount(0)
          }
        }
        await expect
          .poll(async () => (await fixture.observe()).nativeState, { timeout: 60_000 })
          .toBe('COMPLETED')
        await expect
          .poll(async () => (await fixture.observe()).lifecycles[0]?.receipt?.state, {
            timeout: 15_000
          })
          .toBe('ACCEPTED')
        // Terminal lifecycle acknowledgment precedes Main's signed generation closure.
        // Freeze the reload baseline only after that original live path has finished.
        await expect
          .poll(
            async () => {
              const current = await fixture.observe()
              return (
                current.closures.length === 1 &&
                current.closures[0]?.receipt?.state === 'ACCEPTED' &&
                current.closures[0]?.receipt?.generationClosureState === 'CLOSED'
              )
            },
            { timeout: 20_000, message: 'Original Java generation closure before reload baseline' }
          )
          .toBe(true)
        report.checks.push({ actualOriginalClosureAcceptedBeforeReload: true })
        await expect(page.getByText('真实员工联调回复', { exact: true }).first()).toBeVisible()
        const observed = await fixture.observe()
        assert.deepEqual(observed.failures, [])
        assert.equal(observed.ownerCount, 1)
        assert.equal(observed.stats.issuePosts, 1)
        assert.equal(observed.stats.claimPosts, 1)
        assert.equal(observed.credentials.length, 2)
        const atomicAdmission =
            observed.requestAdmissionProfile === 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2',
          requestProofs = atomicAdmission
            ? observed.nativeTurns[0].registrations
            : observed.nativeTurns[0].confirmations
        if (atomicAdmission) {
          const expectedRequests = javaRotationChain ? 3 : javaRotation ? 2 : 1
          assert.equal(observed.nativeTurns[0].confirmations.length, 0)
          assert.equal(requestProofs.length, expectedRequests)
          assert(
            !observed.controlHttpObservations.some((entry) =>
              entry.path.includes('/native-request-holds')
            )
          )
          assert.equal(
            observed.controlHttpObservations.filter(
              (entry) => entry.method === 'POST' && entry.path.endsWith(':prove')
            ).length,
            expectedRequests
          )
          for (const proof of requestProofs) {
            assert.equal(proof.original.profile, 'NATIVE_REQUEST_REGISTRATION_V2')
            assert.equal(proof.original.owner.nativeThreadId, observed.nativeThreadId)
            assert.equal(proof.original.nativeTurnId, observed.nativeTurns[0].nativeTurnId)
            assert.match(proof.confirmationHash, /^[0-9a-f]{64}$/)
            assert.equal(proof.outcome.registration.state, 'PROVED')
            assert.equal(proof.outcome.registration.confirmationHash, proof.confirmationHash)
          }
          report.checks.push({ actualMainV2RequestProofs: expectedRequests, legacyHoldCalls: 0 })
        }
        if (javaRotation) {
          const replacements = javaRotationChain ? 2 : 1
          assert.equal(observed.stats.renewalPosts, replacements)
          assert.equal(observed.stats.replacementIssuePosts, replacements)
          assert.equal(observed.stats.replacementClaimPosts, replacements)
          assert.equal(observed.credentialReplacements.length, replacements)
          assert(
            observed.credentialReplacements.every((entry) => entry.receipt.state === 'ACCEPTED')
          )
          const candidates = observed.replacementKeyOperations.filter(
            (entry) => entry.intent.action === 'CLAIM'
          )
          assert.equal(candidates.length, replacements)
          assert(
            candidates.every(
              (candidate) =>
                candidate.receipt.state === 'ACCEPTED' &&
                candidate.materialState === 'CLEANUP_REQUIRED'
            )
          )
          assert.equal(requestProofs.length, replacements + 1)
          assert.equal(
            new Set(requestProofs.map((entry) => entry.original.owner.credentialId)).size,
            replacements + 1
          )
          assert(
            observed.nativeTurns[0].intent.authorityExpiresAt >
              observed.nativeTurns[0].intent.expiresAt
          )
          assert(
            Date.now() > Date.parse(observed.nativeTurns[0].intent.expiresAt),
            'ORIGINAL_FIVE_MINUTE_DEADLINE_NOT_REACHED'
          )
          const cleanupSources = observed.replacementKeyOperations.filter(
            (entry) => entry.intent.action === 'ISSUE'
          )
          assert.equal(cleanupSources.length, replacements)
          // Terminal cleanup processes every candidate in order. A first-candidate ACK
          // does not mean the remaining original cleanup has finished before reload.
          await expect
            .poll(
              async () => {
                const current = await fixture.observe()
                return cleanupSources.every((source) =>
                  current.credentialCleanups.some(
                    (entry) =>
                      entry.intent.credentialOperationId === source.intent.operationId &&
                      entry.receipt?.state === 'ACCEPTED'
                  )
                )
              },
              { timeout: 20_000, message: 'All original candidate cleanups before reload baseline' }
            )
            .toBe(true)
          report.checks.push({
            firstAutomaticCandidateAcrossOriginalExpiry: true,
            ...(javaRotationChain ? { twoAutomaticAdoptionsAcrossTwoNativeExpiries: true } : {}),
            oneGeneration: true,
            twoCredentialHoldConfirmations: true,
            exactTerminalCandidateCleanupAccepted: true,
            originalCandidateCleanupsAccepted: cleanupSources.length
          })
        }
        report.scenarios.push(observed)
        ownedPids = observed.nativePids
        report.stats = observed.stats
        report.completedTurns = 1
        break
      }
      const observed = await (javaRefusal
        ? verifyWorkbenchJavaRefusal({ fixture, page, report })
        : verifyWorkbenchTerminal({ fixture, page, report, scenario, javaControl }))
      ownedPids = observed.nativePids
      report.executionNativeProcessCount = observed.executionNativeProcessCount ?? 0
      report.stats = observed.stats
      report.completedTurns = observed.nativeState === 'COMPLETED' ? 1 : 0
      break
    }
    if (tools && round === 1) {
      const panel = page.locator('[data-slot="server-request-panel"]')
      await expect(panel).toContainText('是否允许执行以下命令？', { timeout: 60_000 })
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
          .poll(async () => (await fixture.observe()).stats.upstreamCalls, {
            timeout: 60_000,
            message: 'Original supplier request after Java credential setup'
          })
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
        fixture.releaseFirstResponse()
      }
    }
    if (queuedFollowUp && round === 1) {
      try {
        await expect
          .poll(async () => (await fixture.observe()).stats.upstreamCalls, {
            timeout: 60_000,
            message: 'Original supplier request after Java credential setup'
          })
          .toBe(1)
        await composer.fill('原工作台明确追问 2')
        await page.getByRole('button', { name: '将追问加入队列', exact: true }).click()
        await expect(page.locator('[data-slot="queued-follow-up-list"]')).toContainText(
          '原工作台明确追问 2'
        )
      } finally {
        fixture.releaseFirstResponse()
      }
      // The next generation must be started by the queue, with no second Send click.
      round = 2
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
        {
          timeout: longTool && round === 1 ? 400_000 : 60_000,
          message: `original App round ${round}`
        }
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
      : Number(steer) + (tools || plugins || longTool ? 2 : 0) + Number(autoCompact)
    if (javaEntries) {
      assert.equal(observed.requestAdmissionProfile, 'NATIVE_REQUEST_ATOMIC_ADMISSION_V2')
      assert.equal(observed.stats.upstreamCalls, round + extraRequests)
      const proofs = observed.nativeTurns.flatMap((turn) => turn.registrations)
      assert.equal(proofs.length, round + extraRequests)
      assert.equal(observed.stats.proofPosts, round + extraRequests)
      for (const turn of observed.nativeTurns) {
        assert.equal(turn.confirmations.length, 0)
        for (const proof of turn.registrations) {
          assert.equal(proof.original.profile, 'NATIVE_REQUEST_REGISTRATION_V2')
          assert.equal(proof.original.owner.nativeThreadId, observed.nativeThreadId)
          assert(
            (turn.goalTurns ?? [{ id: turn.nativeTurnId }]).some(
              (entry) => entry.id === proof.original.nativeTurnId
            )
          )
          assert.equal(proof.outcome.registration.state, 'PROVED')
          assert.match(proof.confirmationHash, /^[0-9a-f]{64}$/)
          assert.equal(proof.outcome.registration.confirmationHash, proof.confirmationHash)
        }
      }
      assert(
        !observed.controlHttpObservations.some((entry) =>
          entry.path.includes('/native-request-holds')
        )
      )
      report.checks.push({
        round,
        actualMainV2RequestProofs: proofs.length,
        providerCalls: observed.stats.upstreamCalls,
        legacyHoldCalls: 0
      })
    } else {
      assert.equal(observed.stats.nativePosts, round + extraRequests)
      assert.equal(observed.stats.confirmationPosts, round + extraRequests)
      assert.equal(observed.journalContainsKey, false)
    }
    assert.equal(observed.activityEvidence.profile, 'MAIN_NATIVE_EXECUTION_TERMINAL_V3')
    assert.equal(observed.activitySnapshot, null)
    if (longTool && round === 1) {
      const observation = JSON.parse(readFileSync(longToolObservation, 'utf8'))
      assert.equal(observation.state, 'DONE')
      assert(observation.durationMillis >= 301_000)
      assert(observation.progress.length >= 9)
      assert.equal(observed.stats.renewalPosts, 1)
      assert.equal(observed.stats.replacementIssuePosts, 1)
      assert.equal(observed.stats.replacementClaimPosts, 1)
      const fingerprints = observed.nativeTurns[0].registrations.map(
        (entry) => entry.original.owner.nativeKeyFingerprint
      )
      assert.equal(fingerprints.length, 3)
      assert.equal(fingerprints[0], fingerprints[1])
      assert.notEqual(fingerprints[1], fingerprints[2])
      report.longToolObservation = observation
      report.checks.push({
        actualNativeCommandDurationMillis: observation.durationMillis,
        sameGenerationAndTurnAfterNaturalExpiry: true,
        replacementAdoptedByToolResultRequest: true
      })
    }
    if (queuedFollowUp && round === 2) {
      await expect(page.locator('[data-slot="queued-follow-up-list"]')).toHaveCount(0)
      await expect(page.getByText('原工作台明确追问 2', { exact: true }).first()).toBeVisible()
      report.checks.push({
        originalComposerQueuedFollowUpAutomaticallySent: true,
        acceptedGenerationsWithoutSecondSendClick: 2,
        independentlyPreparedAndConfirmed: true
      })
    }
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
            hasLegacySnapshots: Boolean(execution.goalSnapshots?.length),
            finalTurnId: execution.activityEvidence.nativeTurnId,
            mode: execution.intent.executionMode
          }
        },
        { module: output, userData }
      )
      assert.equal(goalExecution.mode, 'GOAL')
      assert.equal(goalExecution.executions, round)
      assert.equal(goalExecution.turnIds.length, 2)
      assert.equal(goalExecution.hasLegacySnapshots, false)
      assert.equal(goalExecution.finalTurnId, goalExecution.turnIds.at(-1))
      report.checks.push({
        oneGoalGeneration: true,
        generation: round,
        actualAutomaticTurns: goalExecution.turnIds.length,
        credentialIssues: observed.stats.issuePosts,
        credentialClaims: observed.stats.claimPosts,
        modelRequests: javaEntries ? observed.stats.upstreamCalls : observed.stats.nativePosts
      })
    }
    if (tools && round === 1) {
      // Verification reads the normal history API; history is not closure or recovery evidence.
      const historyToolNames = await page.evaluate(async (conversationId) => {
        const { messages } = await window.desktopApp.conversations.openConversation({
          conversationId
        })
        return messages.flatMap((message) =>
          message.parts.filter((part) => part.type === 'dynamic-tool').map((part) => part.toolName)
        )
      }, observed.nativeThreadId)
      if (autoCompact) {
        assert(
          historyToolNames.includes('codex_context_compaction'),
          'AUTOMATIC_COMPACTION_ACTIVITY_MISSING'
        )
        report.checks.push({
          automaticLocalCompaction: true,
          syntheticUsageTriggeredNativeThreshold: true,
          modelRequestsWithIndependentMainConfirmations: javaEntries
            ? observed.stats.proofPosts
            : observed.stats.confirmationPosts
        })
      }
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
      assert(historyToolNames.includes('codex_command_execution'))
      assert(historyToolNames.includes('codex_file_change'))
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
  if (coldRestart)
    await verifyWorkbenchColdRestart({
      application,
      page,
      fixture,
      readOwners,
      relaunch: async () => {
        await launchApplication()
        page = await application.firstWindow()
        page.on('pageerror', (error) => errors.push(error.message))
        return { application, page }
      },
      report
    })
  assert.deepEqual(errors, [])
  const evidencePath = process.env.DASWORK_WORKBENCH_EVIDENCE_PATH
  if (evidencePath) await page.screenshot({ path: evidencePath })
  const before = (await fixture.observe()).stats
  await page.reload()
  if (serverLogout) await expect(page.getByLabel('账号', { exact: true })).toBeVisible()
  else await expect(page.getByRole('button', { name: '账户', exact: true })).toBeVisible()
  await page.waitForTimeout(500)
  assert.deepEqual(
    executionEffects((await fixture.observe()).stats),
    executionEffects(before),
    'RELOAD_CREATED_EXECUTION_EFFECTS'
  )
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
        activitySnapshotAvailable: Boolean(observed.activitySnapshot),
        workflowDiagnostic: observed.workflowDiagnostic,
        nativeProcessCount: observed.nativePids.length,
        liveNativeProcessCount: observed.nativePids.filter(alive).length,
        gatewayOpenConnections: observed.gatewayOpenConnections ?? null,
        turnExpiresAt: observed.turnExpiresAt ?? null,
        deadlineTimes: {
          observedAt: observed.deadlineObservation?.original?.observedAt ?? null,
          expiresAt: observed.deadlineObservation?.original?.expiresAt ?? null,
          gatewayConnectedAt: observed.deadlineObservation?.gatewayConnectedAt ?? null,
          gatewayClosedAt: observed.deadlineObservation?.gatewayClosedAt ?? null,
          pendingHoldEnteredAt: observed.deadlineObservation?.pendingHoldEnteredAt ?? null,
          pendingHoldClosedAt: observed.deadlineObservation?.pendingHoldClosedAt ?? null
        },
        ...(javaPositive
          ? {
              nativeTurns: observed.nativeTurns,
              bootstrapObservation: observed.bootstrapObservation,
              preparation: observed.preparation,
              credentials: observed.credentials,
              credentialObservations: observed.credentialObservations,
              holdObservations: observed.holdObservations,
              registrationObservations: observed.registrationObservations,
              deadlineObservations: observed.deadlineObservations,
              controlHttpObservations: observed.controlHttpObservations,
              credentialReplacements: observed.credentialReplacements,
              replacementKeyOperations: observed.replacementKeyOperations,
              credentialCleanups: observed.credentialCleanups
            }
          : {})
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
  if (javaRefusal) fixture?.releaseIssue()
  if (application) await application.close().catch(() => undefined)
  if (fixture) await fixture.shutdown().catch((error) => report.failures.push(error.message))
  if (fixture) ownedPids = fixture.ownedNativePids()
  await expect
    .poll(() => ownedPids.some(alive), { timeout: 15_000, message: 'Owned native process exit' })
    .toBe(false)
    .catch(() => report.failures.push('ORIGINAL_NATIVE_PROCESS_STILL_LIVE'))
  report.ownedNativeProcesses = ownedPids.length
  report.resourcesClosed = !ownedPids.some(alive)
  for (const observed of report.scenarios) {
    delete observed.nativePids
    delete observed.executionNativePids
  }
  if (report.resourcesClosed) {
    try {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    } catch (error) {
      report.resourcesClosed = false
      report.failures.push('TEMPORARY_DIRECTORY_CLEANUP_FAILED')
      report.cleanupFailureCode = ['ENOTEMPTY', 'EBUSY', 'EPERM', 'EACCES'].includes(error?.code)
        ? error.code
        : 'FILESYSTEM_FAILURE'
    }
  }
  if (!report.resourcesClosed) report.retainedTemporaryRoot = root
}
report.finishedAt = new Date().toISOString()
if (mainFailureStages.length) {
  report.mainFailureStages = mainFailureStages
  report.mainFailureObservations = mainFailureObservations
}
if (process.env.DASWORK_NATIVE_CHAT_REPORT)
  writeFileSync(process.env.DASWORK_NATIVE_CHAT_REPORT, JSON.stringify(report, null, 2) + '\n', {
    mode: 0o600
  })
console.log(JSON.stringify(report, null, 2))
if (report.failures.length) process.exitCode = 1
