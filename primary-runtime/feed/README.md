# Primary Runtime feed

This package implements the `daswork publish-runtime` importer and the loopback
HTTPS feed used for development and CI. Both use a flat directory containing
one signed `LATEST.json` per configured feed and immutable versioned ZIPs.
Production Nginx reads the same layout from a persistent host directory.

## Local development

`dev:import` selects a successful `final` run for the checked-out commit,
reads its release receipt, imports the original ZIPs, and writes a signed
`development/LATEST.json`. Run from the repository root with Node.js 22.5 or
later, authenticated `gh`, OpenSSL, and a `final` run produced by the current
build workflow. Pass `-- --source-run <id>` to select a specific run of that
commit.

```sh
npm --prefix primary-runtime/feed run dev:import
npm --prefix primary-runtime/feed run dev:serve
npm --prefix desktop-app run dev:local-feed
```

The import creates `var/development/client-profile.json` with the loopback HTTPS
origin, channel, manifest public keys, and CA path. The launcher verifies
reachability and opens Desktop with this profile and an isolated
`primary-runtime-local-feed/` cache. The development signing key remains in the
profile directory outside the served files.
`DASWORK_DEV_LOCAL_FEED_RUNTIME_CACHE_DIR` can override that development cache.

To move an existing development Feed, bring its `var/development/` directory
into this package before running `dev:import`. The import uses the existing keys
and any matching ZIPs and writes the new CA path into `client-profile.json`.

## Release publishing

CI publishes one `*-build-artifacts` per target with its original ZIP and
small `*-final-evidence` artifacts with native acceptance reports. The Linux
R07 job uses the same-run `linux-x64` ZIP with a temporary signed HTTPS feed and
uploads its reports as `primary-runtime-r07-evidence`. After the platform and
R07 gates pass, CI uploads `primary-runtime-final-release` with one
`release.json` linking the repository, run ID and commit to the four versions,
sizes, ZIP SHA-256 digests and reviewed install budgets.

`daswork publish-runtime --source-run-id <id>` validates the selected run and
its release receipt, reuses matching ZIPs in the persistent directory, and downloads
missing ones. The publisher checks size and SHA-256 at import. It switches
`stable/LATEST.json` atomically after all four archive URLs pass HTTPS `HEAD`.
Repeat publication of the active batch keeps its sequence. Rollback republishes
a previous batch with a higher sequence.

Use the [deployment configuration](../../deployments/daswork/README.md#发布-primary-runtime)
to run the publisher. See the [Feed contract](../../docs/specs/primary-runtime-feed-v1.md)
for routes, caching, and sequence handling.
