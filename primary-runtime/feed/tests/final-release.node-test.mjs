import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { jsonBytes, requiredTargets, sha256, validateManifest } from "../src/repository.mjs";
import { publishFinalRuntimeFeed } from "../scripts/final-release.mjs";

const execFileAsync = promisify(execFile);
const githubRepository = "Example/DasWork";
const origin = "https://runtime.example.test";
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const signing = {
  keyId: "stable-test",
  privateKey,
  publicKeys: { "stable-test": publicKey.export({ type: "spki", format: "pem" }) },
};
const budgets = {
  schemaVersion: "daswork-primary-runtime-budgets.v1",
  evidence: { reviewed: true },
  targets: Object.fromEntries(requiredTargets.map((target) => [target, {
    maxArchiveBytes: 1024, maxUnpackedBytes: 2048, minimumFreeDiskBytes: 8192,
    maxColdInstallMs: 1000, maxMainEventLoopDelayP99Ms: 20, maxMainEventLoopDelayMaxMs: 40,
  }])),
};

test("CI writes one release receipt from the four same-run provenance files and reviewed budget", async (t) => {
  const root = await createRoot(t);
  const { receipt } = fakeSource(100);
  const budgetPath = join(root, "runtime-budgets.json");
  const output = join(root, "release.json");
  const budgetBytes = jsonBytes(budgets);
  await writeFile(budgetPath, budgetBytes);
  for (const [target, release] of Object.entries(receipt.targets)) {
    const directory = join(root, "primary-runtime-" + target + "-final-evidence");
    await mkdir(directory);
    await writeFile(join(directory, "provenance.json"), jsonBytes({
      schemaVersion: "daswork-primary-runtime-provenance.v1",
      releaseClass: "engineering-final-candidate",
      target,
      bundleVersion: release.version,
      archiveSha256: release.archiveSha256,
      archiveSizeBytes: release.archiveSizeBytes,
      workflowRun: { repository: githubRepository, id: String(receipt.source.runId) },
      desktopCommit: receipt.source.commit,
      runtimeCommit: receipt.source.commit,
      reviewedBudgetSha256: sha256(budgetBytes),
    }));
  }
  const script = fileURLToPath(new URL("../scripts/final-release-receipt.mjs", import.meta.url));
  const env = { ...process.env, GITHUB_REPOSITORY: githubRepository, GITHUB_SHA: receipt.source.commit };
  const writeReceipt = (runId) => execFileAsync(process.execPath, [script, root, budgetPath, output], {
    env: { ...env, GITHUB_RUN_ID: String(runId) },
  });
  await assert.rejects(writeReceipt(99), /provenance does not match the final run/u);
  await assert.rejects(readFile(output), { code: "ENOENT" });
  await writeReceipt(receipt.source.runId);
  assert.deepEqual(JSON.parse(await readFile(output, "utf8")), receipt);
});

test("imports one original archive per target, reuses the receipt, and rolls back with a higher sequence", async (t) => {
  const root = await createRoot(t);
  const first = fakeSource(101);
  const second = fakeSource(102);
  const headPaths = [];
  const publish = (source, github = source.github) => publishFinalRuntimeFeed({
    repositoryRoot: root, githubRepository, sourceRunId: source.id, origin, signing, github,
    fetchImpl: async (url, init) => {
      assert.equal(init.method, "HEAD");
      assert.equal(init.redirect, "error");
      const path = new URL(url).pathname.slice("/v1/runtime/".length);
      const bytes = await readFile(join(root, path));
      assert.equal(sha256(bytes), sha256(source.payloads.get(path)));
      headPaths.push(path);
      return new Response(null, { headers: { "content-length": String(bytes.length) } });
    },
  });

  const published = await publish(first);
  assert.equal(published.manifest.sequence, 1);
  assert.equal(headPaths.length, 4);
  assert.deepEqual(first.downloads, [
    "primary-runtime-final-release",
    ...requiredTargets.map((target) => "primary-runtime-" + target + "-build-artifacts"),
  ]);
  const manifestPath = join(root, "stable", "LATEST.json");
  assert.equal(sha256(await readFile(manifestPath)), published.manifestSha256);
  const receipt = JSON.parse(await readFile(join(root, ".releases", "stable", "101.json")));
  assert.deepEqual(receipt.source, { repository: githubRepository, runId: 101, commit: first.commit });
  assert.equal(receipt.manifestSha256, published.manifestSha256);

  const offline = {
    json: () => assert.fail("A complete published batch should need no GitHub metadata."),
    download: () => assert.fail("A complete published batch should need no GitHub downloads."),
  };
  assert.equal((await publish(first, offline)).changed, false);
  assert.equal((await publish(second)).manifest.sequence, 2);
  const rollback = await publish(first, offline);
  assert.equal(rollback.manifest.sequence, 3);
  assert.deepEqual(rollback.manifest.releases, published.manifest.releases);
  validateManifest(JSON.parse(await readFile(manifestPath)), signing.publicKeys);
  for (const [path, expected] of second.payloads) {
    assert.deepEqual(await readFile(join(root, path)), expected);
  }
});

test("rejects non-final runs, mismatched receipts and missing targets before importing archives", async (t) => {
  const root = await createRoot(t);
  for (const settings of [
    { mismatchedRun: true },
    { mismatchedCommit: true },
    { missingReceipt: true },
    { missingReceiptTarget: true },
    { missingArchive: true },
    { wrongWorkflow: true },
    { unsuccessful: true },
  ]) {
    const source = fakeSource(123, settings);
    await assert.rejects(
      publishFinalRuntimeFeed({
        repositoryRoot: root, githubRepository, sourceRunId: source.id,
        origin, signing, github: source.github,
        fetchImpl: () => assert.fail("Rejected evidence must stop before HTTPS verification."),
      }),
      /receipt does not match|missing the final release receipt|must contain all four targets|final workflow path|not a successful/u,
    );
    assert.equal(source.downloads.some((name) => name.endsWith("-build-artifacts")), false);
  }
  await assert.rejects(readFile(join(root, "stable", "LATEST.json")), { code: "ENOENT" });
});

test("a failed import preserves valid ZIPs and a retry downloads only missing ones", async (t) => {
  const root = await createRoot(t);
  const source = fakeSource(124);
  const badArtifact = "primary-runtime-win32-x64-build-artifacts";
  const options = {
    repositoryRoot: root, githubRepository, sourceRunId: source.id, origin, signing,
    fetchImpl: async (url) => {
      const bytes = source.payloads.get(new URL(url).pathname.slice("/v1/runtime/".length));
      return new Response(null, { headers: { "content-length": String(bytes.length) } });
    },
  };
  const failingGitHub = {
    ...source.github,
    download: async (artifact, destination, names) => {
      if (artifact.name === badArtifact) throw new Error("interrupted");
      return source.github.download(artifact, destination, names);
    },
  };
  await assert.rejects(publishFinalRuntimeFeed({ ...options, github: failingGitHub }), /interrupted/u);
  await assert.rejects(readFile(join(root, "stable", "LATEST.json")), { code: "ENOENT" });

  source.downloads.length = 0;
  await assert.rejects(publishFinalRuntimeFeed({
    ...options,
    github: source.github,
    fetchImpl: async () => new Response(null, { status: 404 }),
  }), /HTTPS route is unavailable/u);
  assert.deepEqual(source.downloads.filter((name) => name.endsWith("-build-artifacts")), [
    badArtifact, "primary-runtime-linux-x64-build-artifacts",
  ]);
  await assert.rejects(readFile(join(root, "stable", "LATEST.json")), { code: "ENOENT" });

  source.downloads.length = 0;
  assert.equal((await publishFinalRuntimeFeed({ ...options, github: source.github })).manifest.sequence, 1);
  assert.equal(source.downloads.some((name) => name.endsWith("-build-artifacts")), false);
});

async function createRoot(t) {
  const root = await mkdtemp(join(tmpdir(), "daswork-runtime-handoff-test-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

function fakeSource(id, settings = {}) {
  const commit = id.toString(16).padStart(40, "0");
  const downloads = [];
  const artifacts = new Map();
  const payloads = new Map();
  const targets = {};
  for (const target of requiredTargets) {
    const version = commit + "-" + target + "-final";
    const payload = Buffer.from("Runtime archive from run " + id + " on " + target);
    const digest = sha256(payload);
    payloads.set("archives/" + version + "/" + target + "/primary-runtime.zip", payload);
    artifacts.set("primary-runtime-" + target + "-build-artifacts", { "primary-runtime.zip": payload });
    targets[target] = {
      version, archiveSha256: digest, archiveSizeBytes: payload.length, budget: budgets.targets[target],
    };
  }
  if (settings.missingReceiptTarget) delete targets["win32-x64"];
  if (settings.missingArchive) artifacts.delete("primary-runtime-win32-x64-build-artifacts");
  const receipt = {
    schemaVersion: "daswork-primary-runtime-final-release.v1",
    source: {
      repository: githubRepository,
      runId: settings.mismatchedRun ? id - 1 : id,
      commit: settings.mismatchedCommit ? "a".repeat(40) : commit,
    },
    targets,
  };
  if (!settings.missingReceipt) {
    artifacts.set("primary-runtime-final-release", { "release.json": jsonBytes(receipt) });
  }
  return {
    id, commit, downloads, payloads, receipt,
    github: {
      async json(args) {
        if (args[0] === "run") {
          assert.deepEqual(args.slice(0, 5), ["run", "view", String(id), "--repo", githubRepository]);
          return {
            databaseId: id,
            status: "completed",
            conclusion: settings.unsuccessful ? "failure" : "success",
            event: "workflow_dispatch",
            headSha: commit,
            workflowDatabaseId: 42,
          };
        }
        const endpoint = args.at(-1);
        if (endpoint.endsWith("/workflows/42")) {
          return { path: settings.wrongWorkflow ? ".github/workflows/other.yml" : ".github/workflows/primary-runtime-build.yml" };
        }
        assert.equal(endpoint, "repos/" + githubRepository + "/actions/runs/" + id + "/artifacts?per_page=100");
        return { artifacts: [...artifacts.keys()].map((name) => ({ name, expired: false })) };
      },
      async download(artifact, directory, names) {
        downloads.push(artifact.name);
        const files = artifacts.get(artifact.name);
        for (const name of names) {
          assert.ok(files[name], "Expected the workflow artifact to contain " + name);
          const path = join(directory, name);
          await mkdir(join(path, ".."), { recursive: true });
          await writeFile(path, files[name]);
        }
      },
    },
  };
}
