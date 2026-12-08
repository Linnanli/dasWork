import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  canonicalJson,
  jsonBytes,
  makeRuntimeRelease,
  normalizeFeedOrigin,
  publishRuntimeFeed,
  readIfPresent,
  requiredTargets,
  sha256,
  validateManifest,
  writeFileAtomic,
} from "../src/repository.mjs";
import { finalReleaseArtifact, finalReleaseFile, finalReleaseSchema } from "./final-release-receipt.mjs";
import { createGitHubRuntimeSource, runtimeWorkflow } from "./github-artifacts.mjs";

export async function publishFinalRuntimeFeed({
  repositoryRoot,
  githubRepository,
  sourceRunId,
  expectedCommit,
  origin,
  signing,
  channel = "stable",
  sequenceFloor = 0,
  github = createGitHubRuntimeSource(githubRepository),
  fetchImpl = fetch,
}) {
  origin = normalizeFeedOrigin(origin);
  if (sourceRunId !== undefined && (!Number.isSafeInteger(sourceRunId) || sourceRunId <= 0)) {
    throw new Error("Primary Runtime source must be a positive GitHub Actions run ID.");
  }
  const receiptPath = (id) => join(repositoryRoot, ".releases", channel, id + ".json");
  return publishRuntimeFeed({
    repositoryRoot,
    channel,
    signing,
    sequenceFloor,
    selectBatch: async () => {
      const select = () => selectGitHubFinalBatch({
        github, githubRepository, sourceRunId, expectedCommit, origin,
      });
      if (sourceRunId !== undefined) {
        const receipt = await readIfPresent(receiptPath(sourceRunId));
        if (receipt) {
          return batchFromReceipt(receipt, {
            githubRepository, sourceRunId, expectedCommit, origin, signing, channel, select,
          });
        }
      }
      return select();
    },
    checkArchives: channel === "stable" ? (releases) => checkArchiveRoutes(releases, fetchImpl) : undefined,
    recordPublication: async (batch, { manifest, manifestSha256 }) => {
      await writeFileAtomic(receiptPath(batch.source.runId), jsonBytes({
        source: batch.source,
        manifestSha256,
        manifest,
      }), 0o600);
    },
  });
}

function batchFromReceipt(bytes, { githubRepository, sourceRunId, expectedCommit, origin, signing, channel, select }) {
  const { source, manifest, manifestSha256 } = JSON.parse(bytes);
  validateManifest(manifest, signing.publicKeys);
  if (source?.repository !== githubRepository || source.runId !== sourceRunId ||
      !/^[a-f0-9]{40}$/u.test(source.commit) || (expectedCommit && source.commit !== expectedCommit) ||
      manifest.channel !== channel || manifestSha256 !== sha256(jsonBytes(manifest))) {
    throw new Error("Stored Primary Runtime release receipt does not match the selected run.");
  }
  const releases = manifest.releases.map((release) => makeRuntimeRelease({
    target: release.platform + "-" + release.arch,
    version: release.version,
    sizeBytes: release.archiveSizeBytes,
    sha256: release.archiveSha256,
    budget: release.budget,
    origin,
  }));
  let remote;
  return {
    source,
    releases,
    async loadArchive(release, destination) {
      remote ??= await select();
      if (canonicalJson(remote.source) !== canonicalJson(source) ||
          canonicalJson(remote.releases) !== canonicalJson(releases)) {
        throw new Error("The CI release receipt does not match the stored Runtime publication.");
      }
      await remote.loadArchive(release, destination);
    },
  };
}

async function checkArchiveRoutes(releases, fetchImpl) {
  for (const release of releases) {
    const response = await fetchImpl(release.archiveUrl, {
      method: "HEAD",
      redirect: "error",
      headers: { "accept-encoding": "identity" },
      signal: AbortSignal.timeout(15_000),
    });
    if (response.status !== 200 || response.headers.get("content-length") !== String(release.archiveSizeBytes)) {
      throw new Error("Primary Runtime HTTPS route is unavailable or has the wrong size for " +
        release.platform + "-" + release.arch + ".");
    }
  }
}

async function selectGitHubFinalBatch({ github, githubRepository, sourceRunId, expectedCommit, origin }) {
  const candidates = sourceRunId === undefined
    ? await listSuccessfulRuns(github, githubRepository, expectedCommit)
    : [sourceRunId];
  for (const id of candidates) {
    const run = await github.json([
      "run", "view", String(id), "--repo", githubRepository,
      "--json", "databaseId,status,conclusion,event,headSha,workflowDatabaseId",
    ]);
    await assertUsableRuntimeRun({ github, githubRepository, run, id, expectedCommit });
    const listing = await github.json([
      "api", "--hostname", "github.com",
      "repos/" + githubRepository + "/actions/runs/" + id + "/artifacts?per_page=100",
    ]);
    const artifacts = finalArtifacts(listing.artifacts);
    if (artifacts) {
      const source = { repository: githubRepository, runId: id, commit: run.headSha };
      const releases = await readFinalReleases(github, artifacts.receipt, source, origin);
      return {
        source,
        releases,
        loadArchive(release, destination) {
          const target = release.platform + "-" + release.arch;
          return github.download(artifacts.builds[target], destination, ["primary-runtime.zip"]);
        },
      };
    }
    if (sourceRunId !== undefined) {
      throw new Error("Selected run is missing the final release receipt or one of the four build artifacts.");
    }
  }
  throw new Error("No successful Runtime final run with a release receipt and four build artifacts was found for this checkout.");
}

async function listSuccessfulRuns(github, repository, commit) {
  if (!commit) throw new Error("Runtime import requires an explicit source run ID.");
  const runs = await github.json([
    "run", "list", "--repo", repository, "--workflow", runtimeWorkflow,
    "--commit", commit, "--limit", "100", "--json", "databaseId,status,conclusion,event,createdAt",
  ]);
  return runs
    .filter((run) => run.status === "completed" && run.conclusion === "success" && run.event === "workflow_dispatch")
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .map((run) => run.databaseId);
}

async function assertUsableRuntimeRun({ github, githubRepository, run, id, expectedCommit }) {
  if (run?.databaseId !== id || !Number.isSafeInteger(id) || id <= 0 ||
      run.status !== "completed" || run.conclusion !== "success" || run.event !== "workflow_dispatch" ||
      !/^[a-f0-9]{40}$/u.test(run.headSha) || (expectedCommit && run.headSha !== expectedCommit) ||
      !Number.isSafeInteger(run.workflowDatabaseId) || run.workflowDatabaseId <= 0) {
    throw new Error("Primary Runtime source run is not a successful workflow dispatch for the requested source.");
  }
  const workflow = await github.json([
    "api", "--hostname", "github.com",
    "repos/" + githubRepository + "/actions/workflows/" + run.workflowDatabaseId,
  ]);
  if (workflow.path !== runtimeWorkflow) {
    throw new Error("Primary Runtime source run does not belong to the final workflow path.");
  }
}

function finalArtifacts(artifacts) {
  if (!Array.isArray(artifacts)) throw new Error("GitHub Actions artifact listing is invalid.");
  const byName = new Map();
  for (const artifact of artifacts) {
    if (artifact?.expired === false) {
      if (byName.has(artifact.name)) throw new Error("GitHub Actions run contains duplicate artifact names.");
      byName.set(artifact.name, artifact);
    }
  }
  const builds = Object.fromEntries(requiredTargets.map((target) =>
    [target, byName.get("primary-runtime-" + target + "-build-artifacts")]));
  const receipt = byName.get(finalReleaseArtifact);
  if (!receipt || Object.values(builds).some((value) => !value)) return undefined;
  return { builds, receipt };
}

async function readFinalReleases(github, artifact, source, origin) {
  const workspace = await mkdtemp(join(tmpdir(), "daswork-runtime-release-"));
  try {
    await github.download(artifact, workspace, [finalReleaseFile]);
    const receipt = JSON.parse(await readFile(join(workspace, finalReleaseFile), "utf8"));
    if (receipt?.schemaVersion !== finalReleaseSchema ||
        canonicalJson(receipt.source) !== canonicalJson(source)) {
      throw new Error("Primary Runtime release receipt does not match the selected run.");
    }
    const { targets } = receipt;
    if (!targets || Object.keys(targets).length !== requiredTargets.length ||
        requiredTargets.some((target) => !targets[target])) {
      throw new Error("Primary Runtime release receipt must contain all four targets.");
    }
    return requiredTargets.map((target) => {
      const release = targets[target];
      return makeRuntimeRelease({
        target, origin,
        version: release.version,
        sizeBytes: release.archiveSizeBytes,
        sha256: release.archiveSha256,
        budget: release.budget,
      });
    });
  } finally {
    await rm(workspace, { recursive: true, force: true });
  }
}
