#!/usr/bin/env node

import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { assertRuntimeBundleManifest, runtimeBundleFormatVersion } from "../bundle-manifest.mjs";
import { isRuntimeInputPath } from "./runtime-inputs.mjs";
import { sha256 } from "./source-lock.mjs";
import { assertNativeRuntimeTarget, parseRuntimeTargetOption } from "./runtime-target.mjs";
import { readStoredZipArchive } from "./zip-writer.mjs";

const executeFile = promisify(execFile);
const options = parseArgs(process.argv.slice(2));
const target = assertNativeRuntimeTarget(options.target);
const archive = await readFile(options.archivePath);
const entries = readStoredZipArchive(archive);
const entryMap = new Map(entries.map((entry) => [entry.path, entry.data]));
const runtimeManifest = assertRuntimeBundleManifest(
  JSON.parse(requireEntry(entryMap, "runtime.json").toString("utf8")),
);
const inputManifest = JSON.parse(
  requireEntry(entryMap, "provenance/runtime-inputs.manifest.json").toString("utf8"),
);
const inputFileModes = inputFileModesFromManifest(inputManifest, target);
const [platform, arch] = target.split("-");
if (
  runtimeManifest.bundleFormatVersion !== runtimeBundleFormatVersion ||
  runtimeManifest.target?.platform !== platform ||
  runtimeManifest.target?.arch !== arch
) {
  throw new Error("AT-RT-PLATFORM-01 blocked: archive runtime manifest has the wrong target.");
}

const directory = await mkdtemp(join(tmpdir(), "primary-runtime-platform-"));
try {
  const inputRoot = join(directory, "runtime-inputs");
  for (const entry of entries) {
    if (!isRuntimeInputPath(entry.path, target)) continue;
    const path = join(inputRoot, ...entry.path.split("/"));
    const mode = inputFileModes.get(entry.path);
    if (mode === undefined) {
      throw new Error(
        `AT-RT-PLATFORM-01 blocked: archive input ${entry.path} is not bound by its input manifest.`,
      );
    }
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, entry.data, { mode });
    // ZIP entries deliberately do not carry host permissions. The input
    // manifest does, so restore the exact audited mode instead of guessing
    // from a narrow executable-path allowlist.
    await chmod(path, mode);
  }
  await mkdir(inputRoot, { recursive: true });
  await writeFile(
    join(inputRoot, "runtime-inputs.manifest.json"),
    requireEntry(entryMap, "provenance/runtime-inputs.manifest.json"),
  );
  for (const skill of runtimeManifest.bundledSkills) {
    const bytes = requireEntry(entryMap, skill.path);
    if (bytes.byteLength !== skill.sizeBytes || sha256(bytes) !== skill.sha256) {
      throw new Error(`AT-RT-PLATFORM-01 blocked: skill file ${skill.path} differs from its manifest.`);
    }
    const path = join(directory, skill.path);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, bytes);
  }
  const inputReceipt = join(directory, "input-validation.json");
  const verifier = fileURLToPath(
    new URL("./verify-runtime-inputs.mjs", import.meta.url),
  );
  await executeFile(process.execPath, [
    verifier,
    "--target",
    target,
    "--input-root",
    inputRoot,
    "--skills-root",
    join(directory, "skills"),
    "--receipt",
    inputReceipt,
    "--source-lock",
    options.sourceLock,
    "--toolchains-lock",
    options.toolchainsLock,
  ]);
  const inputValidation = JSON.parse(await readFile(inputReceipt, "utf8"));
  const receipt = {
    schemaVersion: "daswork-primary-runtime-platform-validation.v1",
    status: "verified",
    target,
    runner: process.env.RUNNER_IMAGE ?? inputValidation.runner,
    archiveSha256: sha256(archive),
    archiveSizeBytes: archive.byteLength,
    runtimeManifestSha256: sha256(requireEntry(entryMap, "runtime.json")),
    componentSmokeSha256: sha256(requireEntry(entryMap, "provenance/component-smoke.json")),
    inputValidationSha256: sha256(await readFile(inputReceipt)),
    commands: inputValidation.commands,
    documentDependencies: inputValidation.documentDependencies,
    productionTrust: false,
  };
  await mkdir(dirname(options.outputPath), { recursive: true });
  await writeFile(options.outputPath, `${JSON.stringify(receipt, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);
} finally {
  await rm(directory, { recursive: true, force: true });
}

function requireEntry(entryMap, path) {
  const entry = entryMap.get(path);
  if (!entry) throw new Error(`AT-RT-PLATFORM-01 blocked: archive is missing ${path}.`);
  return entry;
}

function inputFileModesFromManifest(manifest, target) {
  if (!Array.isArray(manifest?.files)) {
    throw new Error(
      "AT-RT-PLATFORM-01 blocked: archive input manifest does not contain files.",
    );
  }
  const modes = new Map();
  for (const file of manifest.files) {
    if (!file || !isRuntimeInputPath(file.path, target)) {
      throw new Error("AT-RT-PLATFORM-01 blocked: archive input manifest contains an unexpected file path.");
    }
    if (typeof file.mode !== "string" || !/^10[067][0-7]{3}$/u.test(file.mode)) {
      throw new Error(
        "AT-RT-PLATFORM-01 blocked: archive input manifest contains an invalid file mode.",
      );
    }
    const mode = Number.parseInt(file.mode, 8) & 0o777;
    if (modes.has(file.path)) {
      throw new Error(
        "AT-RT-PLATFORM-01 blocked: archive input manifest has duplicate paths.",
      );
    }
    modes.set(file.path, mode);
  }
  return modes;
}

function parseArgs(argv) {
  const target = parseRuntimeTargetOption(argv);
  const values = new Map();
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (!argument.startsWith("--")) throw new Error(`Unknown argument: ${argument}`);
    const separator = argument.indexOf("=");
    const name = separator < 0 ? argument : argument.slice(0, separator);
    if (!new Set(["--target", "--archive", "--output", "--source-lock", "--toolchains-lock"]).has(name)) {
      throw new Error(`Unknown argument: ${argument}`);
    }
    const value = separator < 0 ? argv[++index] : argument.slice(separator + 1);
    if (!value || value.startsWith("--")) throw new Error(`Expected a value for ${name}.`);
    if (values.has(name)) throw new Error(`Duplicate argument: ${name}`);
    values.set(name, value);
  }
  const required = (name) => {
    const value = values.get(name);
    if (!value) throw new Error(`Expected ${name} <path>.`);
    return resolve(value);
  };
  return {
    target: target ?? required("--target"),
    archivePath: required("--archive"),
    outputPath: required("--output"),
    sourceLock: resolve(
      values.get("--source-lock") ??
        fileURLToPath(new URL("../runtime-sources.lock.json", import.meta.url)),
    ),
    toolchainsLock: resolve(
      values.get("--toolchains-lock") ??
        fileURLToPath(
          new URL("../runtime-toolchains.lock.json", import.meta.url),
        ),
    ),
  };
}
