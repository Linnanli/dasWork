# macOS LibreOffice sandbox verification

## Current status

On 2026-12-07, both macOS v4 `final` ZIPs passed DOCX, XLSX, and PPTX
conversion in real dasCowork app-server sandbox turns. The tests installed
each ZIP from the signed engineering feed into a fresh Desktop profile
and checked the active archive digest and the installed LibreOffice
provenance. Desktop source commit `e7f4c4d234b852efe0e00f23937d2e00380deaac`
and the signed manifest SHA-256 `554c824ea0d56337a563463fab5e5af20d1002a83cb15b1a87ffa3ef7e2ab4d7`
identify the inputs.
[Engineering final build](https://github.com/Linnanli/dasWork/actions/runs/47680256867)

| Target and environment | Final ZIP SHA-256 | Result |
| --- | --- | --- |
| Intel, native macOS 15 runner (Darwin 24.6.0) | `f9fe85bb996965320416075ef8733bca6c50bad906365c66b5b0dd9dc1571bbe` | DOCX, XLSX, and PPTX passed. [Receipts and output](https://github.com/Linnanli/dasWork/actions/runs/47730921212/artifacts/16022601154) |
| Apple Silicon, native macOS 15 runner (Darwin 24.6.0) | `12d517bc3b57af95c9adc82786a48f8fb06ff909bbb721bae7052a76f7b1c81c` | DOCX, XLSX, and PPTX passed. [Receipts and output](https://github.com/Linnanli/dasWork/actions/runs/47730921212/artifacts/16020964347) |

Both CI jobs ran `AT-RT-LIBREOFFICE-SANDBOX` with the pinned Codex CLI
`0.158.0-alpha.2.1` and bundled Codex LibreOffice `25.2-headless-codex.1`.
The turn used `workspaceWrite` with network access disabled, and the
AF_UNIX bind probe was denied.
Each conversion used default headless arguments and an isolated LibreOffice
profile, completed without elevation, produced one PDF page with the expected
text, and rendered a nonblank page. The tests checked the process group and
profile cleanup. A native macOS 26.5.2 Intel run (Darwin 25.5.0) also passed
for the same archive. The local retry ran the conversion commands through
Bash after zsh rejected the fixture's `status` variable.
[Final Mac validation run](https://github.com/Linnanli/dasWork/actions/runs/47730921212)

[Primary Runtime v4 acceptance record](primary-runtime-v4-acceptance.md)

[Primary Runtime implementation plan](<../需求文档/Primary Runtime 改造/Primary Runtime 改造执行计划.md>)

## Codex Runtime reference

On 2026-12-04, the default Codex tool sandbox on Intel macOS (Darwin 25.5.0,
x86_64) denied the AF_UNIX bind probe with `EPERM`. The installed Codex
Runtime wrapper at
`~/.cache/codex-runtimes/codex-primary-runtime/dependencies/bin/override/soffice`
ran all three conversions in that environment. Each run had a fresh
LibreOffice user profile and output directory.

| Repository fixture | Result |
| --- | --- |
| [DOCX](../../primary-runtime/fixtures/officecli/complex-existing.docx) | Exit 0, one PDF page, representative text extracted. |
| [XLSX](../../primary-runtime/fixtures/officecli/complex-existing.xlsx) | Exit 0, one PDF page, representative text extracted. |
| [PPTX](../../desktop-app/tests/e2e/fixtures/artifact-presentation.pptx) | Exit 0, one PDF page, `Artifact PPTX` extracted, one PNG rendered by Poppler. |

The PPTX check used the comparison driver's `default` mode. DOCX and XLSX
also used separate writable `XDG_CACHE_HOME` directories. Page rendering
was checked on the PPTX output. The local component manifest
`dependencies/native/libreoffice-headless/manifest.json` records a source
reference and a patch digest. The contents of the Codex patch are unavailable.

## Upstream precedents

- Collabora's macOS LibreOfficeKit config enables `--enable-macosx-sandbox`.
  The LibreOffice request handler keeps processing requests while omitting
  `SingleOfficeIPC`. The build flag also brings app-bundle signing
  requirements. The project patch applies the IPC behavior to opted-in
  headless invocations.
  [Collabora build change](https://www.mail-archive.com/libreoffice%40lists.freedesktop.org/msg359633.html) ·
  [LibreOffice request handler](https://github.com/LibreOffice/core/blob/cf55f45554a356e77e7977c6a28679069017157f/desktop/source/app/officeipcthread.cxx#L664-L678) ·
  [Configure option](https://github.com/LibreOffice/core/blob/cf55f45554a356e77e7977c6a28679069017157f/configure.ac#L2190-L2195)
- SlimLO runs a separate LibreOfficeKit worker and communicates over standard
  input and output. LibreOfficeKit calls `RequestHandler::Enable(false)`.
  SlimLO's conversion implementation currently accepts DOCX. Supporting XLSX
  and PPTX through this route would require a custom worker and build.
  [SlimLO design](https://github.com/mapo80/libreoffice-to-pdf#how-it-works) ·
  [SlimLO format check](https://github.com/mapo80/libreoffice-to-pdf/blob/main/slimlo-api/src/slimlo.cxx#L329-L346) ·
  [LibreOfficeKit initialization](https://github.com/LibreOffice/core/blob/cf55f45554a356e77e7977c6a28679069017157f/desktop/source/lib/init.cxx#L8368-L8380)

## Historical baseline (2026-09-27)

The original experiment was tracked in
`.omx/plans/2026-09-27-libreoffice-macos-sandbox.md`.
Unrestricted runs, Codex tool sandbox runs, and restricted dasCowork
app-server turns are distinct test environments.

The working tree had pre-existing edits at the start of this task. The initial
`git status --short` was saved outside the repository at
`/private/tmp/dascowork-lo-worktree-status-20260927.txt`; no reset or stash was
performed.

The repository fixture is
`desktop-app/tests/e2e/fixtures/artifact-presentation.pptx`, SHA-256
`b4b895254bf6173f6f0186d3030d9273808c8d530a1e15f4218af98918253103`.
Its OOXML has **one slide**, containing `Artifact PPTX`. This is the public CI
input; the separate user PPTX under `../test2` is local-only and must not be
uploaded to CI artifacts.

Prior local observations are preserved at
`/private/tmp/dascowork-lo-26.8-verify/`. Its `RESULT.md`,
`sandbox-results.json`, and `sandbox-denials.txt` report:

| Binary | Test environment | Fixture result | Local 10-slide result |
| --- | --- | --- | --- |
| Existing official 26.2.6 | Codex tool default restricted sandbox | SIGABRT (-6), no PDF | SIGABRT (-6), no PDF |
| Official 26.8.0.3 x86_64 DMG, SHA-256 `2dcbce4894e01bc1ecd594658e2cbda70ff7bfcd0b310f35d38887797172d09e` | Codex tool default restricted sandbox | Exit 1, no PDF | Exit 1, no PDF |
| Same official 26.8.0.3 DMG | Outside sandbox | Not recorded | Exit 0, 10-page PDF with extracted text |

The observed restricted `soffice` process was denied `network-bind` for
`/private/tmp/OSL_PIPE_501_SingleOfficeIPC_*`. This is evidence of an IPC
obstacle, **not** proof that it is the only obstacle. These historical runs
did not include an explicit AF_UNIX denial probe. No real app-server restricted
turn has been verified yet. Apple Silicon has not been tested.

The host is x86_64 and `xcode-select -p` points to Command Line Tools;
`xcodebuild -version` fails because full Xcode is not selected. The installed
Codex CLI exposes `codex sandbox [OPTIONS] [COMMAND]...` and supports
`--sandbox-state-json`; its precise effective state must be recorded for each
future strict test.

## Required per-run report

Store one JSON report per conversion, including failures:

- Host OS/architecture; LibreOffice source tag, immutable commit, source
  archive SHA-256, patch SHA-256, binary SHA-256, and Runtime archive SHA-256.
- Environment class (`outside`, `codex-tool-restricted`, or
  `app-server-restricted`), effective sandbox configuration and origin, AF_UNIX
  probe result, whether any command was elevated, and any sandbox denials.
- Exact executable and argument array, relevant environment, input SHA-256,
  fresh output/profile paths, start/end timestamps, duration, exit code or
  signal, stdout, stderr, and timeout/cancellation state.
- Expected/actual slide or PDF page count, `pdfinfo` output, expected text and
  `pdftotext` result, `pdftoppm` page count, visual review outcome, output
  SHA-256 and size, remaining processes, and temp cleanup result.

An unrun field must say `not tested`; an unavailable signal must say
`unavailable`. Exit zero or a nonempty PDF alone is insufficient.

## Project patch

The [project patch](../../primary-runtime/patches/libreoffice-macos-headless-no-ipc.patch)
is bound by the [build lock](../../primary-runtime/libreoffice-build.lock.json)
to LibreOffice 26.8.0.3 commit `cf55f45554a356e77e7977c6a28679069017157f`
and source archive SHA-256
`10cf530dcbf171ff40c34c9c2a32d43d0bd8a7fa00150b99667ac820b40e9aa5`.

Source inspection at that tag found the following control flow:

1. `Desktop::Init` reads `CommandLineArgs::IsHeadless()` and calls
   `RequestHandler::Enable(true)` in `desktop/source/app/app.cxx`.
2. `RequestHandler::Enable(false)` in
   `desktop/source/app/officeipcthread.cxx` creates `pGlobal` and returns OK
   without creating `PipeIpcThread`.
3. Later `Desktop::Main` calls `RequestHandler::EnableRequests()`, fills
   `ProcessDocumentsRequest` from command-line conversion arguments, then
   calls `ExecuteCmdLineRequests`; the latter dispatches conversion requests
   using `pGlobal`. This is the same branch upstream uses for its
   `HAVE_FEATURE_MACOSX_SANDBOX` build, without enabling that global feature.

The patch passes `Enable(false)` on macOS when `IsHeadless()` is true
and `rtl::Bootstrap::get` resolves `DASWORK_HEADLESS_NO_IPC` to `1`.
The build lock's patch digest matched and `git apply --check` passed
against `app.cxx` at the pinned commit.

| Invocation | Expected IPC argument on macOS | Result during the September 2026 experiment |
| --- | --- | --- |
| Headless conversion using the default setting | `true` | Pending |
| Headless conversion with `-env:DASWORK_HEADLESS_NO_IPC=1` | `false` | Pending |
| `--convert-to pdf` with the opt-in and without an explicit `--headless` | `false` | Pending |
| Non-headless invocation with the opt-in | `true` | Pending |

Use the [comparison driver](../../primary-runtime/scripts/verify-libreoffice-sandbox.mjs)
in `default` and `enabled` modes to exercise the same conversion before
and after adding the opt-in. Use a fresh profile, output directory and
writable font cache for each run. The existing `switch-only` mode is another
opted-in headless conversion because `--convert-to` calls `setHeadless()`.
A check of the non-headless branch requires a non-conversion invocation
whose effective mode is non-headless.
[LibreOffice command-line parsing](https://github.com/LibreOffice/core/blob/cf55f45554a356e77e7977c6a28679069017157f/desktop/source/app/cmdlineargs.cxx#L556-L565)

## P2 experiment handoff

`primary-runtime/scripts/build-libreoffice-headless.mjs` accepts a native
`--target`, the pinned source `--source-archive`, a new empty `--output`
directory, and optional `--jobs`. Example on an Intel Mac with full Xcode
16.4, GNU Make 4+, autoconf, aclocal, and pkg-config:

```sh
node primary-runtime/scripts/build-libreoffice-headless.mjs \
  --target=darwin-x64 \
  --source-archive=/private/tmp/dascowork-lo-source-26.8.0.3/core-libreoffice-26.8.0.3.tar.gz \
  --output=/private/tmp/dascowork-lo-intel-build \
  --jobs=3
```

The script checks the archive, patch, upstream configuration, and
`download.lst` hashes before building. It generates `sources.ver` from the
locked tag because the GitHub tag archive has neither `.git` nor the
release-tarball file, while LibreOffice's `Makefile.fetch` reads that file
unconditionally. It disables help, dictionaries, translations, and the
developer kit to avoid unneeded build inputs. Online update and crash reporting
are disabled because this conversion-only build has neither a release update
service nor a privacy-policy URL. JUnit-based Java tests are disabled at
configure time; Impress and the PPTX/PDF paths remain in the
upstream macOS distribution configuration. `make fetch` is followed by a
second SHA-256 check of each fetched external archive against the pinned
`download.lst`. On success it emits `LibreOffice.app` and
`source-build-report.json`.

`.github/workflows/libreoffice-headless-build.yml` is a manual Intel build
experiment and does not publish a Release or change Runtime locks. Running
the local build command on this host failed at the Xcode preflight:
`xcrun: missing DEVELOPER_DIR path: /Applications/Xcode_16.4.app/Contents/Developer`.
The host has only Command Line Tools. GitHub CLI authentication succeeded
when checked outside the local network sandbox; the earlier in-sandbox
"invalid token" message was a network-sandbox artifact.

The isolated branch `codex/libreoffice-macos-sandbox` has run the manual
experiment without publishing any user document or replacing a Runtime lock:

| GitHub Actions run | Result | Build evidence |
| --- | --- | --- |
| [36301249414](https://github.com/Linnanli/dasWork/actions/runs/36301249414) | Failed | Intel runner has no GNU Make 4+ by default. |
| [36301519394](https://github.com/Linnanli/dasWork/actions/runs/36301519394) | Failed | Homebrew bottle fetch used an invalid flag. |
| [36301675516](https://github.com/Linnanli/dasWork/actions/runs/36301675516) | Failed | Pinned GNU Make installed; `aclocal` was absent. |
| [36301890885](https://github.com/Linnanli/dasWork/actions/runs/36301890885) | Failed | Runner Automake metadata had not been refreshed. |
| [36302016187](https://github.com/Linnanli/dasWork/actions/runs/36302016187) | Failed | Locked Automake installed; direct `spawn` of upstream `autogen.sh` returned `ENOEXEC`. |
| [36302233032](https://github.com/Linnanli/dasWork/actions/runs/36302233032) | Failed | Upstream rejected runner-selected `/usr/local/bin/pkgconf`; it accepts the Homebrew `pkg-config` symlink. |
| [36302542386](https://github.com/Linnanli/dasWork/actions/runs/36302542386) | Failed | `pkg-config` accepted; runner `gperf 3.0.3` is below upstream's minimum. |
| [36302901288](https://github.com/Linnanli/dasWork/actions/runs/36302901288) | Failed | `gperf 3.3` passed; upstream macOS configuration enabled the developer kit and then required absent Doxygen. The experiment now disables the unused developer kit. |
| [36303378766](https://github.com/Linnanli/dasWork/actions/runs/36303378766) | Failed | The unused developer kit was disabled. Configuration then required a privacy-policy URL because upstream's macOS distribution enables online update; the conversion build now disables online update and Breakpad instead of inventing a policy URL. |
| [36303937942](https://github.com/Linnanli/dasWork/actions/runs/36303937942) | Failed | Configuration accepted disabled update/crash reporting, then required absent JUnit 4 for Java tests; the build now uses upstream `--without-junit`. |
| [36304729543](https://github.com/Linnanli/dasWork/actions/runs/36304729543) | Failed | Configuration and `make fetch` completed. Our external-source audit rejected the empty `external/tarballs/cargo` directory that upstream `Makefile.fetch` creates unconditionally. The audit now accepts only an empty Cargo directory; populated Cargo caches still fail until separately checksum-verified. |
| [36307424852](https://github.com/Linnanli/dasWork/actions/runs/36307424852/job/108586684586) | Failed | The Intel job reached DMG packaging, which could not find `libnet_bootstrap.dylib` and the `net_*.filelist` files. The artifact upload was skipped. |

In the recorded Intel job, configure found `dotnet` with `--disable-odk`
set. Upstream produced the .NET components only when the developer kit was
enabled, while the installer selected the files whenever .NET was enabled.
Add upstream's `--without-dotnet` to the
[build script](../../primary-runtime/scripts/build-libreoffice-headless.mjs)
and rerun the build to verify packaging. The source lock describes both
macOS targets, and the experiment workflow currently runs Intel. Build
`darwin-arm64` natively as well. Exercise the installed artifacts in
actual dasCowork app-server restricted turns with the three Office fixtures.
[LibreOffice .NET configure option](https://github.com/LibreOffice/core/blob/cf55f45554a356e77e7977c6a28679069017157f/configure.ac#L3099-L3103)

The repeatable strict comparison driver is
`primary-runtime/scripts/verify-libreoffice-sandbox.mjs`. It first confirms an
AF_UNIX bind is denied, then runs the selected binary with a fresh profile and
output directory, retaining exit status, PDF page/text/render checks, hashes,
and stdout/stderr in `report.json`. A local control run of the official 26.8
binary with the repository fixture produced
`/private/tmp/dascowork-lo-p2-comparison/official-26.8-default-5PMt8d/report.json`:
the probe was denied with `EPERM`, conversion exited 1, and no PDF appeared.
This control ran in the Codex tool sandbox.
