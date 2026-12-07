# Primary Runtime feed

The read-only HTTPS server serves a signed `/v1/runtime/<channel>/LATEST.json`
and versioned ZIPs. The publisher verifies staged ZIPs and evidence before
advancing the current snapshot. Archive URLs are immutable across snapshot
changes. TLS and an exact HTTP `Host` allowlist protect the serving entry point.
The serving process holds no signing keys.

## Local development

The development publisher atomically replaces the regular file `current.json` to select a verified metadata snapshot.

Run from the repository root with a validated engineering build available to
the importer.

```sh
npm --prefix services/primary-runtime-feed run dev:import
npm --prefix services/primary-runtime-feed run dev:serve
npm --prefix desktop-app run dev:local-feed
```

The import creates `var/development/client-profile.json` containing the loopback
HTTPS origin, channel, manifest public keys, and CA certificate path. The
launcher verifies reachability and passes the signed Feed settings to Main. It
clears inherited root and archive overrides and isolates the Runtime cache in
`primary-runtime-local-feed/` under the app user data directory.
`DASWORK_DEV_LOCAL_FEED_RUNTIME_CACHE_DIR` can override that development cache.

Run `npm --prefix services/primary-runtime-feed run dev:refresh` to sign fresh
metadata while the server remains running. A refresh reuses the indexed ZIPs
and increases the sequence. Signing keys stay with the local development
publisher.

## Engineering publishing

The engineering workflow receives an exact source run ID. It downloads four
target artifacts and the signed manifest, verifies staging with
`assemble-release-staging`, and publishes with `publish-release`. Staging binds
each ZIP to provenance, component smoke, native platform results and reviewed
install budgets. The aggregate carries engineering evidence and a public key.
The production origin and key custody are release configuration.

The standalone server uses `PRIMARY_RUNTIME_FEED_ALLOWED_HOSTS` for exact
comma-separated host or host:port entries. For route definitions and the
sequence policy, see the [Feed contract](../../docs/specs/primary-runtime-feed-v1.md).
