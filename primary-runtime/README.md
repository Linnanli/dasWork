# Primary Runtime builder

The builder packages the four native targets `darwin-x64`, `darwin-arm64`,
`win32-x64`, and `linux-x64`. All use the shared [bundle manifest](bundle-manifest.schema.json)
and decoder in `bundle-manifest.mjs`. The archive contains Node.js and
its managed npm libraries, Python and its managed wheels, LibreOffice, Poppler,
fonts, and the BiSheng Office Skills and spreadsheet workflow. `runtime.json` identifies
the target and bundle version and binds the declared files and paths to the
canonical file manifest. The signed Feed binds the outer ZIP by size and SHA-256.

The default source objects and build tools are pinned in
`runtime-sources.lock.json` and `runtime-toolchains.lock.json`. Fetch the source
objects first, then materialize and verify the inputs on a matching target
builder. The materializer uses the pinned wheels and npm dependency tree
offline. Windows extracts the locked upstream LibreOffice MSI. The Linux x64
and both macOS recipes extract only the LibreOffice component from the pinned
Codex Runtime `26.1205.10035` archives. Linux uses `26.8.0.0.alpha0-codex.1`
and both Mac architectures use `25.2-headless-codex.1`. The ZIP keeps the
publisher manifest and license notices, and input validation binds the
manifest, native build identifier and executable digest to the target.

The Codex archive URLs identify the binary inputs. Public redistribution of
those binaries requires access to their corresponding source code, including
the Codex modifications. See [MPL-2.0 section 3.2](https://www.mozilla.org/en-US/MPL/2.0/#distribution-of-executable-form).

## Checks and evidence

- `npm --prefix primary-runtime test` runs contract and producer tests.
- `verify:inputs --inputs-only` checks the native input tree, versions, and
  dependencies before packaging. `verify` checks the ZIP and `verify:platform`
  verifies Office creation, editing, and rendering from the unpacked archive.
  Run `verify:inputs` without `--inputs-only` to diagnose Office behavior directly
  from a local input tree.
- The [build workflow](../.github/workflows/primary-runtime-build.yml) produces
  target archives, input and file manifests, SBOM, third-party notices, SHA-256,
  native smoke and installer results. Calibration and independent review supply
  budgets for final engineering staging.
- On macOS, the actual restricted app-server conversion checks DOCX, XLSX and
  PPTX separately. Keep the component provenance, results, and render evidence
  together under the tested target and ZIP digest. See the
  [macOS verification record](../docs/verification/libreoffice-macos-sandbox.md).
- Install and roll back the matching Desktop and Runtime versions together.
  The Desktop manifest requires the four Office Skills and their spreadsheet workflow.
- The synthetic generator produces small v4 A/B bundles for the explicitly
  enabled engineering test. The release publisher and ordinary Desktop
  installer reject the synthetic marker.

The [engineering acceptance record](../docs/verification/primary-runtime-v4-acceptance.md)
tracks target ZIP digests and signed Desktop results. The [Feed package](feed/README.md)
handles release publishing and the local HTTPS Feed. Its [contract](../docs/specs/primary-runtime-feed-v1.md)
documents the engineering publishing path and the public release trust boundary.
