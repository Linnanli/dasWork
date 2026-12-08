import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { request } from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  canonicalSignedPayload,
  makeRuntimeRelease,
  publishRuntimeFeed,
  requiredTargets,
  runtimeFeedPathForRequest,
  sha256,
  validateManifest,
} from "../src/repository.mjs";
import { createPrimaryRuntimeFeedServer } from "../src/server.mjs";

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const signing = {
  keyId: "test-manifest",
  privateKey,
  publicKeys: { "test-manifest": publicKey.export({ type: "spki", format: "pem" }) },
};
const manifestRoute = "/v1/runtime/stable/LATEST.json";

test("routes only signed manifests and supported immutable archives", () => {
  assert.equal(runtimeFeedPathForRequest(manifestRoute), "stable/LATEST.json");
  assert.equal(
    runtimeFeedPathForRequest("/v1/runtime/archives/4.0.0/linux-x64/primary-runtime.zip"),
    "archives/4.0.0/linux-x64/primary-runtime.zip",
  );
  assert.equal(runtimeFeedPathForRequest("/v1/runtime/stable/current.json"), null);
  assert.equal(runtimeFeedPathForRequest("/v1/runtime/archives/../linux-x64/primary-runtime.zip"), null);
  assert.equal(runtimeFeedPathForRequest("/v1/runtime/archives/4.0.0/linux-arm64/primary-runtime.zip"), null);
  assert.equal(canonicalSignedPayload({ b: 2, a: 1, signature: "ignored" }), '{"a":1,"b":2}');
});

test("serves immutable archives before switching the signed manifest over HTTPS", async (t) => {
  const root = await testDirectory(t);
  const { origin, requestAsset } = await startFeed(t, root);
  const first = fixtureBatch("version-a", origin);
  const next = fixtureBatch("version-b", origin);
  assert.equal((await requestAsset(manifestRoute)).status, 404);
  assert.equal((await requestAsset("/v1/runtime/missing")).status, 404);

  const publishInitial = await publish(root, first, async (releases) => {
    assert.equal((await requestAsset(manifestRoute)).status, 404);
    for (const release of releases) {
      const response = await requestAsset(new URL(release.archiveUrl).pathname, "HEAD");
      assert.equal(response.status, 200);
      assert.equal(response.headers["content-length"], String(release.archiveSizeBytes));
      assert.match(response.headers["cache-control"], /immutable/u);
      assert.equal(response.body.length, 0);
    }
  });

  const active = await requestAsset(manifestRoute);
  const parsed = validateManifest(JSON.parse(active.body), signing.publicKeys);
  assert.equal(active.headers["cache-control"], "no-store");
  assert.equal(sha256(active.body), publishInitial.manifestSha256);
  assert.equal(parsed.sequence, 1);
  assert.deepEqual(Object.keys(parsed).sort(), ["channel", "keyId", "releases", "schemaVersion", "sequence", "signature"]);
  assert.throws(() => validateManifest({ ...parsed, sequence: 2 }, signing.publicKeys), /signature is invalid/u);

  await publish(root, next);
  assert.equal(JSON.parse((await requestAsset(manifestRoute)).body).sequence, 2);
  const previousArchive = await requestAsset(new URL(first.releases[0].archiveUrl).pathname);
  assert.equal(previousArchive.status, 200);
  assert.equal(sha256(previousArchive.body), first.releases[0].archiveSha256);
  assert.equal((await requestAsset(manifestRoute, "GET", "wrong.example")).status, 421);
  assert.equal((await requestAsset(manifestRoute, "POST")).status, 405);

  const rollback = await publish(root, first);
  assert.equal(rollback.manifest.sequence, 3);
  assert.deepEqual(rollback.manifest.releases, first.releases);
  assert.deepEqual(await readdir(root).then((entries) => entries.sort()), ["archives", "stable"]);
});

test("reuses validated archives and preserves the active manifest on failure", async (t) => {
  const root = await testDirectory(t);
  const path = join(root, "stable", "LATEST.json");
  const initial = fixtureBatch("version-a");
  const first = await publish(root, initial);
  const activeBytes = await readFile(path);
  const loads = [];
  const repeat = await publish(root, { ...initial, loadArchive: (...args) => loads.push(args) });
  assert.equal(repeat.changed, false);
  assert.equal(repeat.manifestSha256, first.manifestSha256);
  assert.deepEqual(loads, []);

  const candidate = fixtureBatch("version-b");
  await assert.rejects(
    publish(root, { ...candidate, releases: candidate.releases.slice(0, 3) }),
    /requires all four/u,
  );
  await assert.rejects(
    publish(root, { ...candidate, loadArchive: async () => { throw new Error("download interrupted"); } }),
    /download interrupted/u,
  );
  await assert.rejects(
    publish(root, {
      ...candidate, loadArchive: (_release, directory) => writeFile(join(directory, "primary-runtime.zip"), "corrupt"),
    }),
    /size or SHA-256 mismatch/u,
  );
  await assert.rejects(
    publish(root, fixtureBatch("version-a", undefined, "-new-content")),
    /size or SHA-256 mismatch/u,
  );
  await assert.rejects(
    publish(root, candidate, async () => { throw new Error("HTTPS route missing"); }),
    /HTTPS route missing/u,
  );
  assert.deepEqual(await readFile(path), activeBytes);

  const resumed = await publish(root, {
    ...candidate, loadArchive: () => assert.fail("All valid archives should already be on disk."),
  });
  assert.equal(resumed.manifest.sequence, 2);
});

test("checks the current sequence under the short lock before promoting a prepared batch", async (t) => {
  const root = await testDirectory(t);
  await publish(root, fixtureBatch("version-a"));
  const prepared = Promise.withResolvers();
  const proceed = Promise.withResolvers();
  const delayed = publish(root, fixtureBatch("version-b"), async () => {
    prepared.resolve();
    await proceed.promise;
  });
  await prepared.promise;
  const winner = await publish(root, fixtureBatch("version-c"));
  proceed.resolve();
  await assert.rejects(delayed, /changed during import/u);
  assert.equal(sha256(await readFile(join(root, "stable", "LATEST.json"))), winner.manifestSha256);
});

test("preserves the active manifest while an interrupted commit leaves a lock behind", async (t) => {
  const root = await testDirectory(t);
  const original = await publish(root, fixtureBatch("version-a"));
  const manifestPath = join(root, "stable", "LATEST.json");
  const lock = join(root, ".publish-lock");
  await mkdir(lock);

  const candidate = fixtureBatch("version-b");
  await assert.rejects(publish(root, candidate), /lock is occupied.*\.publish-lock/u);
  assert.equal(sha256(await readFile(manifestPath)), original.manifestSha256);

  await rmdir(lock);
  const resumed = await publish(root, {
    ...candidate,
    loadArchive: () => assert.fail("The retry should use the ZIPs prepared before the commit."),
  });
  assert.equal(resumed.manifest.sequence, 2);
  assert.equal(sha256(await readFile(manifestPath)), resumed.manifestSha256);
});

function publish(repositoryRoot, batch, checkArchives) {
  return publishRuntimeFeed({
    repositoryRoot,
    channel: "stable",
    signing,
    selectBatch: async () => batch,
    checkArchives,
  });
}

function fixtureBatch(version, origin = "https://feed.example.test", suffix = "") {
  const files = new Map();
  const releases = requiredTargets.map((target) => {
    const bytes = Buffer.from(version + target + suffix);
    files.set(target, bytes);
    return makeRuntimeRelease({
      target, origin, version,
      sha256: sha256(bytes),
      sizeBytes: bytes.length,
      budget: {
        maxArchiveBytes: 1024, maxUnpackedBytes: 2048, minimumFreeDiskBytes: 8192,
        maxColdInstallMs: 1000, maxMainEventLoopDelayP99Ms: 20, maxMainEventLoopDelayMaxMs: 40,
      },
    });
  });
  return {
    releases,
    loadArchive: (release, directory) => writeFile(join(directory, "primary-runtime.zip"),
      files.get(release.platform + "-" + release.arch)),
  };
}

async function testDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(), "daswork-runtime-feed-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function startFeed(t, repositoryRoot) {
  const tlsRoot = await testDirectory(t);
  const keyPath = join(tlsRoot, "key.pem");
  const certPath = join(tlsRoot, "cert.pem");
  await promisify(execFile)("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath,
    "-out", certPath, "-subj", "/CN=feed.example.test", "-days", "1",
  ]);
  const ca = await readFile(certPath);
  const server = await createPrimaryRuntimeFeedServer({
    repositoryRoot, tls: { keyPath, certPath }, allowedHosts: ["feed.example.test"],
  });
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  return {
    origin: "https://127.0.0.1:" + port,
    requestAsset: (path, method = "GET", host = "feed.example.test") => new Promise((resolve, reject) => {
      const query = request({
        hostname: "127.0.0.1", port, path, method, ca, servername: "feed.example.test", headers: { host },
      }, async (response) => {
        try {
          const chunks = [];
          for await (const chunk of response) chunks.push(chunk);
          resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) });
        } catch (error) {
          reject(error);
        }
      });
      query.once("error", reject);
      query.end();
    }),
  };
}
