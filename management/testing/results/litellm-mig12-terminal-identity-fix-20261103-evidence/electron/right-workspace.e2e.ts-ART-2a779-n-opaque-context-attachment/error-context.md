# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: right-workspace.e2e.ts >> ARTIFACT-E2E-01 opens a workspace PPTX in its own Artifact tab and adds an opaque context attachment
- Location: tests/e2e/right-workspace.e2e.ts:424:5

# Error details

```
Error: page.evaluate: Error: Error invoking remote method 'codex:add-local-model': Error: No handler registered for 'codex:add-local-model'
```

# Test source

```ts
  11  | } from '@playwright/test'
  12  | import electronExecutable from 'electron'
  13  | import type { AddLocalModelInput } from '../../../src/shared/codexIpcApi'
  14  | import type { MockBackend } from './mockBackend'
  15  | 
  16  | export const appRoot = resolve(__dirname, '..', '..', '..')
  17  | export const repoRoot = resolve(appRoot, '..')
  18  | 
  19  | export function e2eTempRoot(): string {
  20  |   // GitHub-hosted Windows runners expose a short D:\a\_temp root. Prefer it
  21  |   // so Runtime dependency paths remain below the Windows DLL loader limit.
  22  |   return process.env.RUNNER_TEMP?.trim() || tmpdir()
  23  | }
  24  | 
  25  | export type LaunchAppOptions = {
  26  |   initialModel?: AddLocalModelInput
  27  |   /** Relaunch an existing profile without creating the same local model twice. */
  28  |   reuseExistingModel?: boolean
  29  |   configureCodexHome?: (codexHomeDir: string) => Promise<void>
  30  |   userDataDir?: string
  31  |   codexHomeDir?: string
  32  |   preserveDataDirectories?: boolean
  33  |   executablePath?: string
  34  |   args?: string[]
  35  |   cwd?: string
  36  |   launchTimeoutMs?: number
  37  |   /** Extra environment values for an E2E launch. Undefined values remove inherited variables. */
  38  |   environment?: NodeJS.ProcessEnv
  39  | }
  40  | 
  41  | const appTempDirs = new WeakMap<ElectronApplication, string[]>()
  42  | const e2eLaunchCooldownMs = 1_500
  43  | let nextE2eLaunchAt = 0
  44  | 
  45  | // Keep the generated roots compact so Runtime-owned scripts (notably the
  46  | // Windows Python presentation lint path) stay below MAX_PATH after the
  47  | // version/target/plugin directories are appended.
  48  | const e2eUserDataPrefix = 'dsc-ud-'
  49  | const e2eCodexHomePrefix = 'dsc-ch-'
  50  | 
  51  | export type AppReadinessSnapshot = {
  52  |   bridgeReady: boolean
  53  |   modelCatalogReady: boolean
  54  |   composerMounted: boolean
  55  |   composerEditable: boolean
  56  |   sendButtonPresent: boolean
  57  |   stopButtonPresent: boolean
  58  |   probeError: string | null
  59  | }
  60  | 
  61  | export async function launchApp(
  62  |   backend: Pick<MockBackend, 'baseUrl'> &
  63  |     Partial<Pick<MockBackend, 'modelApiBasePath' | 'capabilities'>>,
  64  |   logs: string[],
  65  |   options: LaunchAppOptions = {}
  66  | ): Promise<ElectronApplication> {
  67  |   const userDataDir = options.userDataDir ?? (await mkdtemp(join(e2eTempRoot(), e2eUserDataPrefix)))
  68  |   const codexHomeDir =
  69  |     options.codexHomeDir ?? (await mkdtemp(join(e2eTempRoot(), e2eCodexHomePrefix)))
  70  |   const dataDirectories = [userDataDir, codexHomeDir]
  71  |   const documentsDir = join(userDataDir, 'Documents')
  72  |   let app: ElectronApplication | undefined
  73  | 
  74  |   try {
  75  |     await waitForE2eLaunchCooldown()
  76  |     await mkdir(documentsDir, { recursive: true })
  77  |     await options.configureCodexHome?.(codexHomeDir)
  78  |     app = await electron.launch({
  79  |       executablePath: options.executablePath ?? electronExecutable,
  80  |       args: options.args ?? ['.'],
  81  |       cwd: options.cwd ?? appRoot,
  82  |       env: {
  83  |         ...process.env,
  84  |         CODEX_ASP_DEBUG_PACKETS: '1',
  85  |         CODEX_APP_SERVER_DISABLE_MANAGED_CONFIG: '1',
  86  |         CODEX_HOME: codexHomeDir,
  87  |         DASWORK_E2E_DOCUMENTS_DIR: documentsDir,
  88  |         DASWORK_E2E_USER_DATA_DIR: userDataDir,
  89  |         ELECTRON_ENABLE_LOGGING: '1',
  90  |         TEMP: e2eTempRoot(),
  91  |         TMP: e2eTempRoot(),
  92  |         ...options.environment
  93  |       },
  94  |       timeout: options.launchTimeoutMs ?? 30_000
  95  |     })
  96  |     appTempDirs.set(app, options.preserveDataDirectories ? [] : dataDirectories)
  97  |     collectMainProcessLogs(app.process().stdout, 'stdout', logs)
  98  |     collectMainProcessLogs(app.process().stderr, 'stderr', logs)
  99  |     const page = await app.firstWindow()
  100 |     await page.waitForFunction(() => Boolean(window.desktopApp?.codex?.addLocalModel))
  101 |     const initialModel: AddLocalModelInput = options.initialModel ?? {
  102 |       platform: 'custom',
  103 |       baseUrl: `${backend.baseUrl}${backend.modelApiBasePath ?? ''}`,
  104 |       fullUrl: false,
  105 |       apiKey: 'sk-e2e-test-key',
  106 |       modelId: 'qwen3.7-plus',
  107 |       imageInput: backend.capabilities?.includes('image') ? 'supported' : 'unsupported',
  108 |       apiMode: 'responses'
  109 |     }
  110 |     if (!options.reuseExistingModel) {
> 111 |       await page.evaluate(
      |                  ^ Error: page.evaluate: Error: Error invoking remote method 'codex:add-local-model': Error: No handler registered for 'codex:add-local-model'
  112 |         async (input) => window.desktopApp.codex.addLocalModel(input),
  113 |         initialModel
  114 |       )
  115 |     }
  116 |     await page.reload()
  117 |     await expectAppReady(page)
  118 |   } catch (error) {
  119 |     if (app) await terminateElectronApp(app)
  120 |     else markE2eLaunchClosed()
  121 |     if (app) appTempDirs.delete(app)
  122 |     if (!options.preserveDataDirectories) await cleanupTempDirs(dataDirectories)
  123 |     throw error
  124 |   }
  125 | 
  126 |   return app
  127 | }
  128 | 
  129 | /**
  130 |  * Waits for the renderer, public preload API, model catalog, and composer to
  131 |  * agree that the application is ready for an E2E interaction.
  132 |  */
  133 | export async function expectAppReady(page: Page): Promise<void> {
  134 |   await page.waitForLoadState('domcontentloaded')
  135 |   await expect
  136 |     .poll(() => page.evaluate(collectAppReadinessSnapshot), { timeout: 20_000 })
  137 |     .toEqual({
  138 |       bridgeReady: true,
  139 |       modelCatalogReady: true,
  140 |       composerMounted: true,
  141 |       composerEditable: true,
  142 |       sendButtonPresent: true,
  143 |       stopButtonPresent: false,
  144 |       probeError: null
  145 |     })
  146 | }
  147 | 
  148 | /**
  149 |  * Browser-side readiness probe. Keep this closure-free so Playwright can
  150 |  * serialize it for both the ready gate and captured diagnostics.
  151 |  */
  152 | export async function collectAppReadinessSnapshot(
  153 |   probeTimeoutMs = 3_000
  154 | ): Promise<AppReadinessSnapshot> {
  155 |   const composerState = {
  156 |     composerMounted: Boolean(
  157 |       document.querySelector('.aui-composer-root') && document.querySelector('.aui-lexical-input')
  158 |     ),
  159 |     composerEditable: Boolean(document.querySelector('.aui-lexical-input[contenteditable="true"]')),
  160 |     sendButtonPresent: Boolean(
  161 |       document.querySelector(
  162 |         '[role="button"][aria-label="发送消息"], button[aria-label="发送消息"]'
  163 |       )
  164 |     ),
  165 |     stopButtonPresent: Boolean(
  166 |       document.querySelector(
  167 |         '[role="button"][aria-label="停止生成"], button[aria-label="停止生成"]'
  168 |       )
  169 |     )
  170 |   }
  171 |   const codex = window.desktopApp?.codex
  172 |   if (!codex) {
  173 |     return {
  174 |       bridgeReady: false,
  175 |       modelCatalogReady: false,
  176 |       ...composerState,
  177 |       probeError: 'Desktop Codex API is unavailable'
  178 |     }
  179 |   }
  180 | 
  181 |   const withDeadline = async <T>(operation: Promise<T>): Promise<T> => {
  182 |     let timeout: ReturnType<typeof setTimeout> | undefined
  183 |     try {
  184 |       return await Promise.race([
  185 |         operation,
  186 |         new Promise<never>((_, reject) => {
  187 |           timeout = setTimeout(
  188 |             () => reject(new Error('E2E readiness probe timed out')),
  189 |             probeTimeoutMs
  190 |           )
  191 |         })
  192 |       ])
  193 |     } finally {
  194 |       if (timeout) clearTimeout(timeout)
  195 |     }
  196 |   }
  197 | 
  198 |   try {
  199 |     const catalog = await withDeadline(codex.listModels())
  200 |     const selectedModelExists = catalog.selectedModelId
  201 |       ? catalog.models.some((model) => model.id === catalog.selectedModelId)
  202 |       : catalog.models.length === 1
  203 |     return {
  204 |       bridgeReady: true,
  205 |       modelCatalogReady: catalog.models.length > 0 && selectedModelExists,
  206 |       ...composerState,
  207 |       probeError: null
  208 |     }
  209 |   } catch (error) {
  210 |     return {
  211 |       bridgeReady: false,
```