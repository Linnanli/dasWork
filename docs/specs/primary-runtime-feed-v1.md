# Primary Runtime Feed v1

| Path | Use | Cache |
| --- | --- | --- |
| `/v1/runtime/<channel>/LATEST.json` | A signed manifest naming the release archives, target budgets, validity window, and sequence | `no-cache` with ETag |
| `/v1/runtime/archives/<version>/<platform>-<arch>/primary-runtime.zip` | An immutable archive bound to the manifest by size and SHA-256 | Immutable with ETag |

Packaged Desktop reads the channel, manifest URL, allowed HTTPS origins and
Ed25519 public keys from its product resource. Main enforces the configured
origin, rejects redirects, and bounds metadata size. It verifies recursively
key-sorted JSON with the top-level `signature` omitted. The bundle format in
`runtime.json` has its own version.

Main serializes updates to the single `trustState.manifest` checkpoint. It stores
the sequence, payload hash, key ID, public-key fingerprint, acceptance time,
channel and origin. A higher sequence can advance it. Equal sequence requires
identical payload and signing identity. A lower sequence or different content at
an equal sequence is rejected. A local package rollback preserves the accepted
checkpoint. To republish an older archive, issue a higher signed sequence.
Public key rotation uses overlapping trusted keys in the packaged resource.
The first update from the former on-disk checkpoint also requires a higher
sequence and replaces that checkpoint atomically.

The publisher checks the four supported target ZIPs and their evidence before
switching the metadata snapshot. The cumulative archive index preserves
previously served assets and prevents reusing any URL for different bytes.
Target evidence binds the archive to the source and toolchain locks, file and
input manifests, SBOM, notices, native smoke and reviewed performance results.

The Actions aggregate and loopback fixtures use engineering signing identities.
Public release requires approved origins, key custody and the applicable
desktop release gates. The serving process receives public verification
material only.
