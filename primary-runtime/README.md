# Primary Runtime builder

The builder packages the four native targets `darwin-x64`, `darwin-arm64`,
`win32-x64`, and `linux-x64`. All use the shared [bundle manifest](bundle-manifest.schema.json)
and decoder in `bundle-manifest.mjs`. The archive contains Node.js and
its managed npm libraries, Python and its managed wheels, OfficeCLI, LibreOffice,
Poppler, fonts, and the Runtime-owned `officecli` Skill. `runtime.json` identifies
the target and bundle version and binds the declared files and paths to the
canonical file manifest. The signed Feed binds the outer ZIP by size and SHA-256.

Source objects and build tools are pinned in `runtime-sources.lock.json`,
`runtime-toolchains.lock.json`, and `libreoffice-build.lock.json`. Run source
fetching first, then materialize and verify the inputs on a matching target
builder. The materializer uses the pinned wheels and npm dependency tree
offline. It extracts the upstream LibreOffice packages on Windows and Linux.
macOS builds the patched LibreOffice source, using `--disable-odk --without-dotnet`,
and preserves a source build report with the output.

## Checks and evidence

- `npm --prefix primary-runtime test` runs contract and producer tests.
- `verify:inputs` checks the native input tree, versions, managed imports, Office
  file creation, and conversion. `verify` checks the ZIP and `verify:platform`
  executes the archive on the target architecture.
- The [build workflow](../.github/workflows/primary-runtime-build.yml) produces
  target archives, input and file manifests, SBOM, third-party notices, SHA-256,
  native smoke and installer results. Calibration and independent review supply
  budgets for final engineering staging.
- On macOS, the actual restricted app-server conversion checks DOCX, XLSX and
  PPTX separately. Keep the source build receipt, results, and render evidence
  together under the tested target and ZIP digest. See the
  [macOS verification record](../docs/verification/libreoffice-macos-sandbox.md).
- The synthetic generator produces small v4 A/B bundles for the explicitly
  enabled engineering test. The release publisher and ordinary Desktop
  installer reject the synthetic marker.

The [engineering acceptance record](../docs/verification/primary-runtime-v4-acceptance.md)
tracks target ZIP digests and signed Desktop results. The [Feed contract](../docs/specs/primary-runtime-feed-v1.md) documents the
engineering publishing path and the public release trust boundary.
