# Primary Runtime Feed v1

This contract defines the W2 handoff from a verified GitHub Actions `final` run
to a static HTTPS origin and packaged Desktop. The publisher prepares the four
immutable archives, then atomically promotes one signed manifest.
[Primary Runtime implementation plan](<../需求文档/Primary Runtime 改造/Primary Runtime 改造执行计划.md>)

| Path | Use | Cache |
| --- | --- | --- |
| `/v1/runtime/stable/LATEST.json` | The current signed release manifest | `no-store` |
| `/v1/runtime/archives/<version>/<platform>-<arch>/primary-runtime.zip` | An immutable archive bound to the manifest by size and SHA-256 | `public, max-age=31536000, immutable` |

The HTTPS origin returns `404` for missing Runtime files. Nginx serves these
paths from a read-only mount. Development and CI serve the same layout with
their own channels and test signing keys.

The envelope contains `schemaVersion`, `sequence`, `channel`, `keyId`,
`releases`, and `signature`. Each release identifies a platform, architecture,
version, archive URL, size, SHA-256, and install budget. The manifest remains
usable until superseded. The bundle format in `runtime.json` has its own version.

Packaged Desktop reads the channel, manifest URL, allowed HTTPS origins, and
Ed25519 public keys from its product resource. Main enforces the configured
origin, rejects redirects, bounds metadata size, and verifies recursively
key-sorted JSON with the top-level `signature` omitted. Main selects the entry
for its own target and checks the size and SHA-256 of the downloaded ZIP.

Main serializes updates to the single `trustState.manifest` checkpoint. It stores
the sequence, payload hash, key ID, public-key fingerprint, audit timestamp,
channel and origin. A higher sequence can advance it. Equal sequence requires
identical payload and signing identity. A lower sequence or different content at
an equal sequence is rejected. A local package rollback preserves the accepted
checkpoint. To republish an older archive, issue a higher signed sequence.
Public key rotation uses overlapping trusted keys in the packaged resource.
The first update from the former on-disk checkpoint also requires a higher
sequence and replaces that checkpoint atomically.

CI owns full archive validation, native acceptance and the Linux R07 gates.
After those gates pass, CI uploads the `primary-runtime-final-release`
artifact. Its `release.json` binds the repository, run ID and commit to the four
targets, archive identities and reviewed install budgets. The publisher checks
the successful source run and matches its release receipt. It verifies each ZIP's
size and SHA-256 at import, checks the four public archive routes with `HEAD`,
and atomically updates `stable/LATEST.json`. Previously served URLs keep their
original bytes. A private release record links the run and commit to the
signed manifest so retries and rollbacks can reuse published files.

Keep the signing private key outside the served directory. Complete the
applicable Desktop release gates before public release. Migrate clients that
require the historical time-window envelope before switching their feed.
[Deployment configuration](../../deployments/daswork/README.md#发布-primary-runtime)
