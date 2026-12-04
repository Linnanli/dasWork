import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { request as httpsRequest } from "node:https";
import {
  copyFile,
  lstat,
  mkdtemp,
  mkdir,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";

import {
  canonicalSignedPayload,
  loadPublishedRuntimeFeedSnapshot,
  publishDevelopmentMetadataSnapshot,
  publishDevelopmentRepositorySnapshot,
  readPublishedRuntimeFeedAsset,
  resolvePublishedRuntimeFeedRoot,
  publishRepository,
  runtimeFeedPathForRequest,
  signFeedMetadata,
  validateReleaseTree,
} from "../src/repository.mjs";
import { assembleReleaseStaging } from "../scripts/assemble-release-staging.mjs";
import {
  createPrimaryRuntimeFeedServer,
  createDevelopmentPrimaryRuntimeFeedServer,
  isAllowedRequestHost,
  normalizeAllowedRequestHosts,
  runtimeFeedInternalErrorBody,
} from "../src/server.mjs";

const MANIFEST_PATH = "/v1/runtime/stable/LATEST.json";
const execFileAsync = promisify(execFile);
const packageRoot = dirname(
  fileURLToPath(new URL("../package.json", import.meta.url)),
);

test("maps only LATEST.json and immutable archives", () => {
  assert.equal(runtimeFeedPathForRequest("/v1/runtime/config.json"), null);
  assert.equal(
    runtimeFeedPathForRequest("/v1/runtime/stable/LATEST.json"),
    "stable/LATEST.json",
  );
  assert.equal(
    runtimeFeedPathForRequest(
      "/v1/runtime/archives/2026.09.10/darwin-arm64/primary-runtime.zip",
    ),
    "archives/2026.09.10/darwin-arm64/primary-runtime.zip",
  );
  assert.equal(
    runtimeFeedPathForRequest(
      "/v1/runtime/archives/2026.09.10/win32-x64/primary-runtime.zip",
    ),
    "archives/2026.09.10/win32-x64/primary-runtime.zip",
  );
  assert.equal(
    runtimeFeedPathForRequest("/v1/runtime/archives/../secret"),
    null,
  );
  assert.equal(runtimeFeedPathForRequest("/v1/runtime/upload"), null);
});

test("serves metadata and archives with exact size, ETag, and immutable archive caching", async () => {
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-"));
  try {
    await mkdir(join(root, "archives", "2026.09.10", "darwin-arm64"), {
      recursive: true,
    });
    await mkdir(join(root, "stable"));
    await writeFile(join(root, "stable", "LATEST.json"), '{"signature":"x"}\n');
    await writeFile(
      join(
        root,
        "archives",
        "2026.09.10",
        "darwin-arm64",
        "primary-runtime.zip",
      ),
      "zip",
    );
    const metadata = await readPublishedRuntimeFeedAsset(root, MANIFEST_PATH);
    const archive = await readPublishedRuntimeFeedAsset(
      root,
      "/v1/runtime/archives/2026.09.10/darwin-arm64/primary-runtime.zip",
    );
    assert.equal(metadata.cacheControl, "no-cache");
    assert.equal(archive.cacheControl, "public, max-age=31536000, immutable");
    assert.equal(archive.size, 3);
    assert.match(archive.etag, /^"[a-f0-9]{64}"$/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("returns missing for valid feed routes whose asset is not published", async () => {
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-missing-"));
  try {
    await assert.doesNotReject(async () => {
      assert.equal(await readPublishedRuntimeFeedAsset(root, MANIFEST_PATH), null);
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("does not expose internal feed errors in the HTTP 500 body", () => {
  assert.equal(
    runtimeFeedInternalErrorBody(
      new Error("/private/tmp/feed/current/stable/LATEST.json cannot be read"),
    ),
    "Runtime feed error",
  );
});

test("refuses non-regular published assets before serving or validating them", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "primary-runtime-feed-nonregular-"),
  );
  try {
    await mkdir(join(root, "stable", "LATEST.json"), { recursive: true });
    await assert.rejects(
      readPublishedRuntimeFeedAsset(root, MANIFEST_PATH),
      /non-regular/u,
    );

    await rm(join(root, "stable", "LATEST.json"), { recursive: true, force: true });
    const verification = await writeReleaseTree(root);
    const archivePath = join(
      root,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "primary-runtime.zip",
    );
    await rm(archivePath);
    await mkdir(archivePath);
    await assert.rejects(
      validateReleaseTree(root, verification),
      /archive size/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("canonical signed payload removes only the signature and has stable key order", () => {
  assert.equal(
    canonicalSignedPayload({ z: 1, signature: "x", a: { b: true } }),
    '{"a":{"b":true},"z":1}',
  );
});

test("P7 feed signing CLI package scripts are registered and callable", async () => {
  const packageJson = JSON.parse(
    await readFile(join(packageRoot, "package.json"), "utf8"),
  );
  assert.equal(
    packageJson.scripts["sign:manifest"],
    "node scripts/sign-manifest.mjs",
  );

  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-cli-"));
  try {
    const signing = generateKeyPairSync("ed25519");
    const keyPath = join(root, "private-key.pem");
    await writeFile(
      keyPath,
      signing.privateKey.export({ type: "pkcs8", format: "pem" }),
      { mode: 0o600 },
    );

    const script = "sign:manifest";
    const label = "manifest";
    const input = join(root, `${label}.unsigned.json`);
    const output = join(root, `${label}.json`);
    await writeFile(
      input,
      `${JSON.stringify({
        schemaVersion: 1,
        sequence: 1,
        keyId: `${label}-test`,
      })}\n`,
    );
    await execFileAsync(
      process.platform === "win32" ? "npm.cmd" : "npm",
      [
        "run",
        script,
        "--",
        "--key",
        keyPath,
        "--input",
        input,
        "--output",
        output,
      ],
      { cwd: packageRoot, timeout: 10_000 },
    );
    const signed = JSON.parse(await readFile(output, "utf8"));
    assert.equal(signed.keyId, `${label}-test`);
    assert.match(signed.signature, /^[A-Za-z0-9+/]+={0,2}$/u);
    assert.equal(
      signed.signature.length > 40,
      true,
      `${script} should write a real signature`,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("accepts only the configured HTTPS Host header", () => {
  const hosts = normalizeAllowedRequestHosts([
    "Feed.Example.Test:9443",
    "[::1]:9443",
  ]);
  assert.deepEqual(hosts, ["feed.example.test:9443", "[::1]:9443"]);
  assert.equal(isAllowedRequestHost("feed.example.test:9443", hosts), true);
  assert.equal(isAllowedRequestHost("[::1]:9443", hosts), true);
  assert.equal(isAllowedRequestHost("feed.example.test", hosts), false);
  assert.equal(isAllowedRequestHost("evil.example.test:9443", hosts), false);
  assert.equal(isAllowedRequestHost(undefined, hosts), false);
  assert.throws(
    () => normalizeAllowedRequestHosts(["https://feed.example.test"]),
    /request host is invalid/u,
  );
});

test("publishing rejects an incomplete matrix or archive/provenance mismatch", async () => {
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-release-"));
  try {
    let verification = await writeReleaseTree(root);
    await assert.doesNotReject(validateReleaseTree(root, verification));

    await writeFile(
      join(
        root,
        "archives",
        "2026.09.10",
        "darwin-arm64",
        "primary-runtime.zip",
      ),
      "tampered",
    );
    await assert.rejects(
      validateReleaseTree(root, verification),
      /(?:size|SHA256)/u,
    );

    verification = await writeReleaseTree(root);
    const manifestPath = join(root, "stable", "LATEST.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.releases.pop();
    await writeFile(manifestPath, JSON.stringify(manifest));
    await assert.rejects(
      validateReleaseTree(root, verification),
      /complete matrix/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("P1a calibration candidates require the explicit local calibration-only allowance", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "primary-runtime-feed-calibration-"),
  );
  try {
    const verification = await writeReleaseTree(root, {
      calibrationCandidateTarget: "darwin-arm64",
    });
    await assert.rejects(
      validateReleaseTree(root, verification),
      /complete matrix/u,
    );
    await assert.doesNotReject(
      validateReleaseTree(root, {
        ...verification,
        allowCalibrationCandidate: true,
      }),
    );
    const provenancePath = join(
      root,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "provenance.json",
    );
    const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
    provenance.releaseClass = "engineering-final-candidate";
    await writeFile(provenancePath, JSON.stringify(provenance));
    await assert.rejects(
      validateReleaseTree(root, {
        ...verification,
        allowCalibrationCandidate: true,
      }),
      /not a P1a calibration candidate/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("publishing replaces a regular pointer and can adopt an existing development snapshot", async () => {
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-published-"));
  const staged = join(root, "staged");
  try {
    const verification = await writeReleaseTree(staged);
    await publishRepository({
      repositoryRoot: root,
      stagedRoot: staged,
      ...verification,
    });
    const pointer = join(root, "current.json");
    assert.ok((await lstat(pointer)).isFile());
    const previous = await resolvePublishedRuntimeFeedRoot(root);
    await rename(previous, join(root, "current"));
    await rm(pointer);
    const legacy = await readPublishedRuntimeFeedAsset(root, MANIFEST_PATH);
    assert.match(legacy.path, /[\\/]current[\\/]/u);
    await publishRepository({ repositoryRoot: root, stagedRoot: staged, ...verification });
    const firstPointer = await readFile(pointer, "utf8");
    const nextStaged = join(root, "next");
    await writeReleaseTree(nextStaged, { signing: verification.signing, version: "2026.09.11", sequence: 4 });
    await publishRepository({ repositoryRoot: root, stagedRoot: nextStaged, ...verification });
    assert.ok((await lstat(pointer)).isFile());
    assert.notEqual(await readFile(pointer, "utf8"), firstPointer);

    const manifest = await readPublishedRuntimeFeedAsset(root, MANIFEST_PATH);
    assert.equal(manifest.contentType, "application/json; charset=utf-8");
    const archive = await readPublishedRuntimeFeedAsset(
      root,
      "/v1/runtime/archives/2026.09.10/darwin-arm64/primary-runtime.zip",
    );
    assert.equal(archive.size, Buffer.byteLength("archive:darwin-arm64"));
    await writeFile(pointer, JSON.stringify({ snapshot: "../current" }));
    await assert.rejects(resolvePublishedRuntimeFeedRoot(root), /invalid snapshot ID/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("publishing rejects a different archive digest for any historically published version target", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "primary-runtime-feed-immutable-"),
  );
  const first = join(root, "first");
  const second = join(root, "second");
  const third = join(root, "third");
  try {
    const verification = await writeReleaseTree(first);
    await publishRepository({
      repositoryRoot: root,
      stagedRoot: first,
      ...verification,
    });

    await writeReleaseTree(second, {
      signing: verification.signing,
      version: "2026.09.11",
      sequence: 4,
    });
    await publishRepository({
      repositoryRoot: root,
      stagedRoot: second,
      ...verification,
    });

    await writeReleaseTree(third, { signing: verification.signing, sequence: 5 });
    const archivePath = join(
      third,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "primary-runtime.zip",
    );
    await writeFile(archivePath, "replacement");
    const archiveSha256 = createHash("sha256")
      .update("replacement")
      .digest("hex");
    const manifestPath = join(third, "stable", "LATEST.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const release = manifest.releases.find(
      (candidate) =>
        candidate.platform === "darwin" && candidate.arch === "arm64",
    );
    release.archiveSizeBytes = Buffer.byteLength("replacement");
    release.archiveSha256 = archiveSha256;
    const provenancePath = join(
      third,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "provenance.json",
    );
    const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
    provenance.archiveSizeBytes = Buffer.byteLength("replacement");
    provenance.archiveSha256 = archiveSha256;
    await writeFile(provenancePath, JSON.stringify(provenance));
    await writeFile(
      manifestPath,
      JSON.stringify(
        signFeedMetadata(manifest, verification.signing.manifest.privateKey),
      ),
    );

    await assert.rejects(
      publishRepository({
        repositoryRoot: root,
        stagedRoot: third,
        ...verification,
      }),
      /immutable archive 2026\.09\.10\/darwin-arm64/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("publication refuses to overwrite an indexed archive that became a symlink", async () => {
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-archive-link-"));
  const first = join(root, "first");
  try {
    const verification = await writeReleaseTree(first);
    await publishRepository({ repositoryRoot: root, stagedRoot: first, ...verification });
    const archive = "archives/2026.09.10/darwin-arm64/primary-runtime.zip";
    await rm(join(root, archive));
    await symlink(join(first, archive), join(root, archive));
    await assert.rejects(
      publishRepository({ repositoryRoot: root, stagedRoot: first, ...verification }),
      /indexed archive size/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("development publishing hot-serves current metadata and only indexed immutable archives", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "primary-runtime-feed-dev-hot-"),
  );
  const first = join(root, "first");
  const second = join(root, "second");
  const tls = join(root, "tls");
  let server;
  try {
    const verification = await writeReleaseTree(first);
    const stagedEvidence = join(
      first,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "evidence",
    );
    await mkdir(stagedEvidence);
    await writeFile(join(stagedEvidence, "runtime.json"), "nested engineering evidence");
    await publishDevelopmentRepositorySnapshot({
      repositoryRoot: root,
      stagedRoot: first,
      ...verification,
    });
    assert.equal(
      await readFile(
        join(root, "archives", "2026.09.10", "darwin-arm64", "evidence", "runtime.json"),
        "utf8",
      ),
      "nested engineering evidence",
    );

    await mkdir(
      join(root, "archives", "2099.01.01", "darwin-arm64"),
      { recursive: true },
    );
    await writeFile(
      join(
        root,
        "archives",
        "2099.01.01",
        "darwin-arm64",
        "primary-runtime.zip",
      ),
      "orphaned archive",
    );

    const tlsPaths = await writeTestTlsMaterial(tls);
    server = await createDevelopmentPrimaryRuntimeFeedServer({
      repositoryRoot: root,
      tls: tlsPaths,
      allowedHosts: ["feed.example.test"],
      manifestPublicKeys: verification.manifestPublicKeys,
    });
    await listen(server);

    const firstManifest = await getJson(server, {
      path: "/v1/runtime/stable/LATEST.json",
    });
    assert.equal(firstManifest.releases[0].version, "2026.09.10");
    assert.equal(
      (
        await getBytes(server, {
          path: "/v1/runtime/archives/2026.09.10/darwin-arm64/primary-runtime.zip",
        })
      ).toString("utf8"),
      "archive:darwin-arm64",
    );
    assert.equal(
      (
        await getBytes(server, {
          path: "/v1/runtime/archives/2099.01.01/darwin-arm64/primary-runtime.zip",
        })
      ).statusCode,
      404,
    );

    await writeReleaseTree(second, {
      signing: verification.signing,
      version: "2026.09.11",
      sequence: 4,
    });
    await publishDevelopmentRepositorySnapshot({
      repositoryRoot: root,
      stagedRoot: second,
      ...verification,
    });

    const secondManifest = await getJson(server, {
      path: "/v1/runtime/stable/LATEST.json",
    });
    assert.equal(secondManifest.releases[0].version, "2026.09.11");
    const concurrentManifests = await Promise.all(
      Array.from({ length: 8 }, () =>
        getJson(server, {
          path: "/v1/runtime/stable/LATEST.json",
        }),
      ),
    );
    assert.deepEqual(
      concurrentManifests.map((manifest) => manifest.releases[0].version),
      Array(8).fill("2026.09.11"),
    );
    assert.equal(
      (
        await getBytes(server, {
          path: "/v1/runtime/archives/2026.09.10/darwin-arm64/primary-runtime.zip",
        })
      ).toString("utf8"),
      "archive:darwin-arm64",
    );

    await close(server);
    server = await createDevelopmentPrimaryRuntimeFeedServer({
      repositoryRoot: root,
      tls: tlsPaths,
      allowedHosts: ["feed.example.test"],
      manifestPublicKeys: verification.manifestPublicKeys,
    });
    await listen(server);
    const restartedOldArchive = await getBytes(server, {
      path: "/v1/runtime/archives/2026.09.10/darwin-arm64/primary-runtime.zip",
    });
    assert.equal(restartedOldArchive.toString("utf8"), "archive:darwin-arm64");
    await writeFile(
      join(
        root,
        "archives",
        "2026.09.10",
        "darwin-arm64",
        "primary-runtime.zip",
      ),
      "ARCHIVE:darwin-arm64",
    );
    await close(server);
    server = await createDevelopmentPrimaryRuntimeFeedServer({
      repositoryRoot: root,
      tls: tlsPaths,
      allowedHosts: ["feed.example.test"],
      manifestPublicKeys: verification.manifestPublicKeys,
    });
    await listen(server);
    const restartAfterHistoricalTamper = await getJson(server, {
      path: "/v1/runtime/stable/LATEST.json",
    });
    assert.equal(
      restartAfterHistoricalTamper.releases[0].version,
      "2026.09.11",
    );

    await writeInvalidSnapshotAndSwitchCurrent(root);
    const refreshErrors = [];
    const originalConsoleError = console.error;
    console.error = (message) => refreshErrors.push(String(message));
    try {
      const lastGoodManifest = await getJson(server, {
        path: "/v1/runtime/stable/LATEST.json",
      });
      assert.equal(lastGoodManifest.releases[0].version, "2026.09.11");
      const repeatedLastGoodManifest = await getJson(server, {
        path: "/v1/runtime/stable/LATEST.json",
      });
      assert.equal(repeatedLastGoodManifest.releases[0].version, "2026.09.11");
    } finally {
      console.error = originalConsoleError;
    }
    assert.equal(refreshErrors.length, 1);
    assert.match(refreshErrors[0], /kept last-good snapshot/u);
    assert.match(refreshErrors[0], /manifest/u);
    await close(server);
    server = undefined;
    await assert.rejects(
      createDevelopmentPrimaryRuntimeFeedServer({
        repositoryRoot: root,
        tls: tlsPaths,
        allowedHosts: ["feed.example.test"],
        manifestPublicKeys: verification.manifestPublicKeys,
      }),
      /manifest|sequence/u,
    );
  } finally {
    if (server?.listening) await close(server);
    await rm(root, { recursive: true, force: true });
  }
});

test("development publishing keeps last-good current on failure and re-signs metadata without archive copies", async () => {
  const root = await mkdtemp(
    join(tmpdir(), "primary-runtime-feed-dev-current-"),
  );
  const first = join(root, "first");
  const refresh = join(root, "refresh");
  const bad = join(root, "bad");
  try {
    const verification = await writeReleaseTree(first);
    await publishDevelopmentRepositorySnapshot({
      repositoryRoot: root,
      stagedRoot: first,
      ...verification,
    });
    const archivePath = join(
      root,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "primary-runtime.zip",
    );
    const beforeRefresh = await lstat(archivePath);
    const publishedProvenancePath = join(
      root,
      "archives",
      "2026.09.10",
      "darwin-arm64",
      "provenance.json",
    );
    const publishedProvenance = await readFile(publishedProvenancePath, "utf8");

    await writeReleaseTree(refresh, { signing: verification.signing, sequence: 4 });
    const refreshManifest = JSON.parse(
      await readFile(
        join(refresh, "stable", "LATEST.json"),
        "utf8",
      ),
    );
    const archiveIndex = JSON.parse(
      await readFile(await resolveCurrent(root, "archive-index.json"), "utf8"),
    );
    await rm(join(refresh, "archives"), { recursive: true, force: true });
    await publishDevelopmentMetadataSnapshot({
      repositoryRoot: root,
      manifest: refreshManifest,
      archiveIndex,
      manifestPublicKeys: verification.manifestPublicKeys,
    });
    const refreshed = await loadPublishedRuntimeFeedSnapshot({
      repositoryRoot: root,
      manifestPublicKeys: verification.manifestPublicKeys,
    });
    assert.equal(refreshed.manifest.sequence, 4);
    assert.deepEqual(refreshed.archiveIndex, archiveIndex);
    const afterRefresh = await lstat(archivePath);
    assert.equal(afterRefresh.ino, beforeRefresh.ino);
    assert.equal(afterRefresh.mtimeMs, beforeRefresh.mtimeMs);
    assert.equal(await readFile(publishedProvenancePath, "utf8"), publishedProvenance);

    const currentManifest = await readFile(
      await resolveCurrent(root, "stable/LATEST.json"),
      { encoding: "utf8" },
    );
    await writeReleaseTree(bad, {
      signing: verification.signing,
      version: "2026.09.11",
      sequence: 4,
    });
    await writeFile(
      join(
        bad,
        "archives",
        "2026.09.11",
        "darwin-arm64",
        "primary-runtime.zip",
      ),
      "tampered",
    );
    await assert.rejects(
      publishDevelopmentRepositorySnapshot({
        repositoryRoot: root,
        stagedRoot: bad,
        ...verification,
      }),
      /(?:size|SHA256)/u,
    );
    assert.equal(
      await readFile(await resolveCurrent(root, "stable/LATEST.json"), "utf8"),
      currentManifest,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("assembles only the signed metadata and four independently verified targets", async () => {
  const source = await mkdtemp(join(tmpdir(), "primary-runtime-feed-source-"));
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-staging-"));
  const output = join(root, "staging");
  try {
    const verification = await writeReleaseTree(source);
    const metadata = await copyMetadata(source, root);
    const targetRoots = await copyTargetRoots(source, root);
    await assert.doesNotReject(
      assembleReleaseStaging({
        outputRoot: output,
        metadataRoot: metadata,
        targetRoots,
        ...verification,
      }),
    );
    await assert.doesNotReject(validateReleaseTree(output, verification));
    await assert.rejects(
      assembleReleaseStaging({
        outputRoot: join(root, "missing-target"),
        metadataRoot: metadata,
        targetRoots: { "darwin-x64": targetRoots["darwin-x64"] },
        ...verification,
      }),
      /include exactly the release matrix/u,
    );
  } finally {
    await rm(source, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  }
});

test("assembles final Runtime releases without a repository patch", async () => {
  const source = await mkdtemp(join(tmpdir(), "primary-runtime-feed-no-patch-"));
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-no-patch-staging-"));
  try {
    const verification = await writeReleaseTree(source);
    const metadata = await copyMetadata(source, root);
    const targetRoots = await copyTargetRoots(source, root);
    for (const targetRoot of Object.values(targetRoots)) {
      const provenancePath = join(targetRoot, "provenance.json");
      const provenance = JSON.parse(await readFile(provenancePath, "utf8"));
      delete provenance.patchSha256;
      await writeFile(provenancePath, JSON.stringify(provenance));
    }

    await assert.doesNotReject(
      assembleReleaseStaging({
        outputRoot: join(root, "without-patch"),
        metadataRoot: metadata,
        targetRoots,
        ...verification,
      }),
    );

    const malformedPath = join(targetRoots["darwin-arm64"], "provenance.json");
    const malformed = JSON.parse(await readFile(malformedPath, "utf8"));
    malformed.patchSha256 = "invalid";
    await writeFile(malformedPath, JSON.stringify(malformed));
    await assert.rejects(
      assembleReleaseStaging({
        outputRoot: join(root, "malformed-patch"),
        metadataRoot: metadata,
        targetRoots,
        ...verification,
      }),
      /darwin-arm64 has incomplete provenance/u,
    );
  } finally {
    await rm(source, { recursive: true, force: true });
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects a structurally valid manifest with an invalid signature", async () => {
  const root = await mkdtemp(join(tmpdir(), "primary-runtime-feed-signature-"));
  try {
    const verification = await writeReleaseTree(root);
    const manifestPath = join(root, "stable", "LATEST.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.signature = "c2lnbmF0dXJlLXRhbXBlcmVk";
    await writeFile(manifestPath, `${JSON.stringify(manifest)}\n`);
    await assert.rejects(
      validateReleaseTree(root, verification),
      /manifest signature is invalid/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

async function writeTestTlsMaterial(root) {
  await mkdir(root, { recursive: true });
  const keyPath = join(root, "key.pem");
  const certPath = join(root, "cert.pem");
  await execFileAsync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPath,
      "-out",
      certPath,
      "-subj",
      "/CN=feed.example.test",
      "-days",
      "1",
    ],
    { timeout: 10_000 },
  );
  return { keyPath, certPath };
}

async function listen(server) {
  await new Promise((resolveListen, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      server.off("error", reject);
      resolveListen(undefined);
    });
  });
}

async function close(server) {
  await new Promise((resolveClose) => server.close(resolveClose));
}

async function getJson(server, { path }) {
  const response = await getBytes(server, { path });
  assert.equal(response.statusCode, 200);
  return JSON.parse(response.toString("utf8"));
}

async function getBytes(server, { path }) {
  const address = server.address();
  assert.equal(typeof address, "object");
  const chunks = [];
  const response = await new Promise((resolveRequest, reject) => {
    const request = httpsRequest(
      {
        hostname: "127.0.0.1",
        port: address.port,
        path,
        method: "GET",
        rejectUnauthorized: false,
        headers: { host: "feed.example.test" },
      },
      (incoming) => {
        incoming.on("data", (chunk) => chunks.push(chunk));
        incoming.on("end", () => resolveRequest(incoming));
      },
    );
    request.once("error", reject);
    request.end();
  });
  const body = Buffer.concat(chunks);
  body.statusCode = response.statusCode;
  return body;
}

async function resolveCurrent(root, path) {
  return join(await resolvePublishedRuntimeFeedRoot(root), path);
}

async function writeInvalidSnapshotAndSwitchCurrent(root) {
  const source = await resolvePublishedRuntimeFeedRoot(root);
  const snapshot = randomUUID();
  const invalid = join(root, "metadata-snapshots", snapshot);
  await mkdir(join(invalid, "stable"), { recursive: true });
  const manifest = JSON.parse(await readFile(join(source, "stable", "LATEST.json"), "utf8"));
  manifest.signature = "c2lnbmF0dXJlLXRhbXBlcmVk";
  await writeFile(join(invalid, "stable", "LATEST.json"), JSON.stringify(manifest));
  await writeFile(
    join(invalid, "archive-index.json"),
    await readFile(join(source, "archive-index.json"), "utf8"),
  );
  const nextPointer = join(root, `current-${snapshot}.json`);
  await writeFile(nextPointer, JSON.stringify({ snapshot }));
  await rename(nextPointer, join(root, "current.json"));
}

async function writeReleaseTree(
  root,
  { calibrationCandidateTarget, signing, version = "2026.09.10", sequence = 3 } = {},
) {
  const now = new Date();
  const issuedAt = new Date(now.getTime() - 60_000).toISOString();
  const expiresAt = new Date(now.getTime() + 60 * 60 * 1000).toISOString();
  const manifestSigning = signing?.manifest ?? generateKeyPairSync("ed25519");
  const targets = calibrationCandidateTarget
    ? [calibrationCandidateTarget]
    : ["darwin-x64", "darwin-arm64", "win32-x64", "linux-x64"];
  const releases = [];
  for (const target of targets) {
    const [platform, arch] = target.split("-");
    const directory = join(root, "archives", version, target);
    const archive = Buffer.from(`archive:${target}`, "utf8");
    const archiveSha256 = createHash("sha256").update(archive).digest("hex");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "primary-runtime.zip"), archive);
    const evidence = Object.fromEntries(
      [
        "sourceLockSha256",
        "toolchainsLockSha256",
        "inputManifestSha256",
        "inputFileManifestSha256",
        "hardLimitsSha256",
        "runtimeManifestSha256",
        "canonicalFileManifestSha256",
        "sbomSha256",
        "noticesSha256",
        "componentSmokeSha256",
        "patchSha256",
        "reviewedBudgetSha256",
        "performanceReportSha256",
      ].map((key, index) => [
        key,
        String(index + 10)
          .repeat(64)
          .slice(0, 64),
      ]),
    );
    await writeFile(
      join(directory, "provenance.json"),
      JSON.stringify({
        schemaVersion: "daswork-primary-runtime-provenance.v1",
        target,
        bundleVersion: version,
        archiveSha256,
        archiveSizeBytes: archive.byteLength,
        releaseClass: calibrationCandidateTarget
          ? "engineering-candidate"
          : "engineering-final-candidate",
        productionTrust: false,
        ...evidence,
        builderIdentity: { name: "test-builder", runner: "test-runner" },
      }),
    );
    for (const name of engineeringEvidenceFiles()) {
      await writeFile(join(directory, name), `${name}:${target}\n`);
    }
    releases.push({
      platform,
      arch,
      version,
      archiveFormat: "zip",
      archiveUrl: `https://feed.example.test/v1/runtime/archives/${version}/${target}/primary-runtime.zip`,
      archiveSizeBytes: archive.byteLength,
      archiveSha256,
      budget: releaseBudget(),
    });
  }
  await mkdir(join(root, "stable"), { recursive: true });
  await writeFile(
    join(root, "stable", "LATEST.json"),
    JSON.stringify(
      signFeedMetadata(
        {
          schemaVersion: 1,
          sequence,
          channel: "stable",
          issuedAt,
          expiresAt,
          keyId: "manifest-test",
          releases,
        },
        manifestSigning.privateKey,
      ),
    ),
  );
  return {
    signing: {
      manifest: manifestSigning,
    },
    manifestPublicKeys: {
      "manifest-test": manifestSigning.publicKey.export({
        type: "spki",
        format: "pem",
      }),
    },
  };
}

function releaseBudget() {
  return {
    maxArchiveBytes: 1000,
    maxUnpackedBytes: 2000,
    minimumFreeDiskBytes: 5750,
    maxColdInstallMs: 1000,
    maxMainEventLoopDelayP99Ms: 50,
    maxMainEventLoopDelayMaxMs: 250,
  };
}

async function copyMetadata(source, root) {
  const metadata = join(root, "metadata");
  await mkdir(join(metadata, "stable"), { recursive: true });
  await copyFile(
    join(source, "stable", "LATEST.json"),
    join(metadata, "stable", "LATEST.json"),
  );
  return metadata;
}

async function copyTargetRoots(source, root) {
  const targets = ["darwin-x64", "darwin-arm64", "win32-x64", "linux-x64"];
  const roots = Object.create(null);
  for (const target of targets) {
    const targetRoot = join(root, "targets", target);
    await mkdir(targetRoot, { recursive: true });
    await copyFile(
      join(source, "archives", "2026.09.10", target, "primary-runtime.zip"),
      join(targetRoot, "primary-runtime.zip"),
    );
    await copyFile(
      join(source, "archives", "2026.09.10", target, "provenance.json"),
      join(targetRoot, "provenance.json"),
    );
    for (const name of engineeringEvidenceFiles()) {
      await copyFile(
        join(source, "archives", "2026.09.10", target, name),
        join(targetRoot, name),
      );
    }
    roots[target] = targetRoot;
  }
  return roots;
}

function engineeringEvidenceFiles() {
  return [
    "runtime.json",
    "canonical-file-manifest.txt",
    "component-smoke.json",
    "build-unpack-measurement.json",
    "platform-validation.json",
    "runtime-inputs.manifest.json",
    "source-fetch.json",
    "performance-report.json",
    "runtime-budgets.json",
  ];
}
