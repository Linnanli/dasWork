# DasWork

改名后的插件隔离与已有数据升级见 [迁移说明](../docs/DasWork-migration.md)。

An Electron application with React and TypeScript

## Recommended IDE Setup

- [VSCode](https://code.visualstudio.com/) + [ESLint](https://marketplace.visualstudio.com/items?itemName=dbaeumer.vscode-eslint) + [Prettier](https://marketplace.visualstudio.com/items?itemName=esbenp.prettier-vscode)

## Project Setup

### Install

```bash
$ npm install
```

The desktop chat runtime requires the Codex CLI on the machine running the app:

```bash
$ codex --version
$ codex login
```

The installed app starts `codex app-server --listen stdio://` from the GUI process `PATH`.
It does not compile, bundle, download, or scan for a repository-local `codex-app-server`.
If the CLI is missing, chat shows: `未找到 Codex CLI。请安装 Codex CLI、将 codex 加入 PATH 并完成登录后重试。`

### Development

From the repository root, run `./scripts/start-client.sh`. It installs dependencies when needed and rebuilds the local Codex client if its build is missing or outdated.

If `desktop-app/.env` is missing, the script copies [`.env.example`](.env.example) to create it. Exported variables take precedence over the file. Restart the client after editing it.

- `DASWORK_ENTERPRISE_API_BASE_URL` sets the management API endpoint for development.
- `DASWORK_ENTERPRISE_INFERENCE_BASE_URL` identifies the local HTTPS inference endpoint that can use the development CA. Set it to the same URL as the server's `ENTERPRISE_NATIVE_INFERENCE_BASE_URL`, including the port and `/v1`. The backend supplies the actual request URL. The client uses system trust when this variable is absent, the URL differs, or the endpoint is remote.

For manual startup, set up `.env` first, then run from `desktop-app`:

```bash
$ npm run dev
```

### Build

```bash
# For windows
$ npm run build:win

# For macOS
$ npm run build:mac

# For Linux
$ npm run build:linux
```

Build scripts only package the Electron app. GitHub prereleases upload installer files as
release attachments, but the generic auto-update URL in `electron-builder.yml` stays unchanged.
Release CI uses the exact `@openai/codex` version locked in `package-lock.json`; it does not
execute a remote install script. Before publishing, CI mounts, installs, or extracts every
published package from local media and launches its packaged executable. It also rejects missing,
empty, stale, or unexpectedly named assets and publishes a `SHA256SUMS` manifest with them.

## Primary Runtime and Presentation Skill

Primary Runtime supplies the controlled Node/Python runtimes, native binaries,
approved Node packages such as `pptxgenjs`, and Runtime-owned bundled plugins used
by Main-owned desktop tools. It is not the Codex app server and it never makes model
requests. Normal chat remains available when Runtime is missing, updating, or blocked.

For a new task on a host where the product feature is enabled,
`load_workspace_dependencies` is always published as a native dynamic tool. Before a
healthy Runtime is active, it returns structured Main-process diagnostics and recovery
guidance instead of a private directory path. The Runtime-owned `presentation-skill`
marketplace and its skills are synchronized after the Runtime activates, then the skill
catalog is reloaded. Existing threads keep their original tool snapshot; newly created
local threads receive the loader when the product feature is enabled.

Packaged applications trust only the signed, public
`primary-runtime-product-config.json` resource. They ignore all
`DASWORK_PRIMARY_RUNTIME_*` environment overrides, including custom development CAs.
Release CI writes the public config endpoint, allowed origins, channel, and separate
config/manifest public keyrings before the installer is signed, then restores the
checked-in disabled configuration. Private signing keys, archive credentials, Runtime
roots, and feed locations are never exposed to the renderer.

For local Feed development, prepare and serve the Feed from
[`primary-runtime/feed`](../primary-runtime/feed/README.md), then run
`npm run dev:local-feed`. The desktop command reads only
`../primary-runtime/feed/var/development/client-profile.json`, validates the
loopback HTTPS origin, public config and manifest keyrings, channel, CA certificate
path, and Feed reachability, then starts ordinary `npm run dev` with signed
product-config environment variables. It strips direct Runtime root, archive, and
manifest overrides before launching Electron.

`dev:local-feed` does not call `gh`, publish artifacts, start the Feed service, or
hold private signing/TLS keys. It also uses the dedicated
`DASWORK_DEV_LOCAL_FEED=1` so Main keeps local Feed downloads and trust state
under the app user data directory in `primary-runtime-local-feed/`. Projects and
other desktop data use the same user data directory as ordinary `npm run dev`.
`DASWORK_DEV_LOCAL_FEED_RUNTIME_CACHE_DIR` can override only the Runtime location.

The deterministic Feed gate is separate from ordinary Mock E2E: set
`DASWORK_PRIMARY_RUNTIME_FEED_E2E=1` and run
`npm run test:e2e:primary-runtime-feed` only after supplying the same signed staging
tree, loopback TLS paths, channel, and public keyrings required by the development
E2E helper. It starts the Feed, clears every direct Runtime override, and verifies the
production app-server → native registry → loader → Runtime Node → authorized
`presentation-skill` command chain.
It intentionally cannot run from a directory fixture or an unsigned archive.

Runtime engineering gates require the authorized source lock, four native-runner
P1a/P3b receipts, reviewed engineering budget, and deterministic presentation evidence.
See the [OfficeCLI migration acceptance record](../docs/verification/officecli-runtime-migration.md)
for the completed engineering verification. GitHub artifact evidence is not a production release.

## Model Configuration

Sign in with an enterprise account and choose one of its authorized models in the
desktop model selector. Administrators configure models, provider credentials, and
model access in the management console. Main loads the authorized catalog from the
management backend and configures the session for Codex app server. Renderer
receives only the safe model summary.

See the [management project guide](../management/README.md) for the administration
entry points and deployment instructions.

The desktop host uses the AI-free
[`@daswork/codex-app-server-client` API](../docs/codex-app-server-client-api.md)
for request lifecycle and transport handling. Architecture and validation commands
are documented in the [development guide](../docs/agent-development-guide.md).


### Optional managed real-model smoke

The development and packaged R01–R06 smoke gates use normal enterprise login,
the authorized V2 model catalog, and Main's private session Key. They do not
accept a provider URL or API Key. Supply the matching `DASWORK_DEV_` or
`DASWORK_RELEASE_` variables:

- `LLM_SMOKE=1`: explicit operator opt-in; running a real gate may incur charges.
- `ADMIN_BACKEND_URL`: the trusted enterprise endpoint; release requires HTTPS.
- `ADMIN_BACKEND_LOGIN` and `ADMIN_BACKEND_PASSWORD`: an authorized acceptance account.
- `MODEL_ID`: the numeric **business** model ID from the authorized catalog.

`MODEL_BASE_URL` and `MODEL_API_KEY` are rejected before building. Login inputs
are removed from Electron's environment; this suite disables traces, screenshots,
and raw native packet logging. Each test confirms enterprise logout before
removing its profile. If logout is unconfirmed, the gate fails and attaches the
retained encrypted profile path and failure code for cleanup of that original
session. Do not replace it with another session or treat a synthetic gate as
formal acceptance. The packaged runner still executes all R01–R06 together,
without per-test retries; it does not bundle or override the Codex CLI.

The 2026-11-04 migration has local synthetic launcher coverage, strict E2E type
checks, and offline configuration contracts. Real R01–R06, enterprise licensing,
CNY cost, and platform release acceptance remain unverified; see the
[current development record](../docs/specs/litellm-mig12-runtime-validation-development-20261103.md).
