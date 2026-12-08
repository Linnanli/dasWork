import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { jsonBytes, requiredTargets, sha256 } from "../src/repository.mjs";

export const finalReleaseArtifact = "primary-runtime-final-release";
export const finalReleaseFile = "release.json";
export const finalReleaseSchema = "daswork-primary-runtime-final-release.v1";

async function writeFinalReleaseReceipt(evidenceRoot, budgetPath, outputPath, source) {
  const budgetBytes = await readFile(budgetPath);
  const budgetSha256 = sha256(budgetBytes);
  const budgets = JSON.parse(budgetBytes);
  const targets = {};
  for (const target of requiredTargets) {
    const path = join(evidenceRoot, "primary-runtime-" + target + "-final-evidence", "provenance.json");
    const provenance = JSON.parse(await readFile(path, "utf8"));
    if (
      provenance.schemaVersion !== "daswork-primary-runtime-provenance.v1" ||
      provenance.releaseClass !== "engineering-final-candidate" ||
      provenance.target !== target ||
      provenance.workflowRun?.repository !== source.repository ||
      provenance.workflowRun.id !== String(source.runId) ||
      provenance.desktopCommit !== source.commit ||
      provenance.runtimeCommit !== source.commit ||
      provenance.reviewedBudgetSha256 !== budgetSha256
    ) {
      throw new Error("Primary Runtime provenance does not match the final run and reviewed budget for " + target + ".");
    }
    targets[target] = {
      version: provenance.bundleVersion,
      archiveSizeBytes: provenance.archiveSizeBytes,
      archiveSha256: provenance.archiveSha256,
      budget: budgets.targets[target],
    };
  }
  await writeFile(outputPath, jsonBytes({ schemaVersion: finalReleaseSchema, source, targets }));
}

if (pathToFileURL(resolve(process.argv[1] ?? "")).href === import.meta.url) {
  const [evidenceRoot, budgetPath, outputPath, ...extra] = process.argv.slice(2);
  if (!evidenceRoot || !budgetPath || !outputPath || extra.length) {
    throw new Error("Expected <final-evidence-root> <reviewed-budget.json> <release.json>.");
  }
  const source = {
    repository: process.env.GITHUB_REPOSITORY,
    runId: Number(process.env.GITHUB_RUN_ID),
    commit: process.env.GITHUB_SHA,
  };
  if (!source.repository || !Number.isSafeInteger(source.runId) || source.runId <= 0 ||
      !/^[a-f0-9]{40}$/u.test(source.commit)) {
    throw new Error("Primary Runtime release receipt requires a GitHub Actions repository, run ID and commit.");
  }
  await writeFinalReleaseReceipt(evidenceRoot, budgetPath, outputPath, source);
}
