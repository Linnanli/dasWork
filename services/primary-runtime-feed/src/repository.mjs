import { createHash, createPublicKey, randomUUID, sign, verify } from "node:crypto";
import {
  copyFile,
  cp,
  link,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

export const FEED_ROOT = "/v1/runtime";
export const ARCHIVE_INDEX_PATH = "archive-index.json";
const maxMetadataBytes = 1024 * 1024;
const publishedPointer = "current.json";
const snapshotDirectory = "metadata-snapshots";
const requiredTargets = [
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "linux-x64",
];
const provenanceSchema = "daswork-primary-runtime-provenance.v1";
const manifestKeys = [
  "schemaVersion",
  "sequence",
  "channel",
  "issuedAt",
  "expiresAt",
  "keyId",
  "releases",
  "signature",
];
const manifestReleaseKeys = [
  "platform",
  "arch",
  "version",
  "archiveFormat",
  "archiveUrl",
  "archiveSizeBytes",
  "archiveSha256",
  "budget",
];
const releaseBudgetKeys = [
  "maxArchiveBytes",
  "maxUnpackedBytes",
  "minimumFreeDiskBytes",
  "maxColdInstallMs",
  "maxMainEventLoopDelayP99Ms",
  "maxMainEventLoopDelayMaxMs",
];
const archiveIndexKeys = ["schemaVersion", "generatedAt", "archives"];
const archiveIndexEntryKeys = [
  "relativePath",
  "version",
  "target",
  "sizeBytes",
  "sha256",
];

export function canonicalJson(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`)
    .join(",")}}`;
}

export function canonicalSignedPayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Signed Runtime feed metadata must be an object.");
  }
  const { signature: _signature, ...unsigned } = value;
  return canonicalJson(unsigned);
}

export function signFeedMetadata(value, privateKey) {
  const payload = canonicalSignedPayload(value);
  return {
    ...value,
    signature: sign(null, Buffer.from(payload, "utf8"), privateKey).toString(
      "base64",
    ),
  };
}

export function verifyFeedMetadataSignature(value, publicKeys, label) {
  if (
    !publicKeys ||
    typeof publicKeys !== "object" ||
    Array.isArray(publicKeys)
  ) {
    throw new Error(`Primary Runtime ${label} public keyring is invalid.`);
  }
  const key = publicKeys[value.keyId];
  if (!key || typeof key !== "string") {
    throw new Error(`Primary Runtime ${label} uses an unknown key ID.`);
  }
  if (!isBase64(value.signature)) {
    throw new Error(`Primary Runtime ${label} signature is not base64.`);
  }
  let publicKey;
  try {
    publicKey = createPublicKey(key);
  } catch {
    throw new Error(`Primary Runtime ${label} public key is invalid.`);
  }
  if (
    !verify(
      null,
      Buffer.from(canonicalSignedPayload(value), "utf8"),
      publicKey,
      Buffer.from(value.signature, "base64"),
    )
  ) {
    throw new Error(`Primary Runtime ${label} signature is invalid.`);
  }
}

export function parseFeedPublicKeyring(value, label) {
  let parsed;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new Error(
      `Primary Runtime ${label} public keyring is not valid JSON.`,
    );
  }
  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    Object.keys(parsed).length === 0 ||
    Object.values(parsed).some(
      (key) => typeof key !== "string" || key.trim().length === 0,
    )
  ) {
    throw new Error(`Primary Runtime ${label} public keyring is invalid.`);
  }
  return parsed;
}

export function runtimeFeedPathForRequest(pathname) {
  const manifest = /^\/v1\/runtime\/([a-z0-9][a-z0-9._-]{0,63})\/LATEST\.json$/u.exec(pathname);
  if (manifest) return `${manifest[1]}/LATEST.json`;
  const archive =
    /^\/v1\/runtime\/archives\/([A-Za-z0-9._+-]+)\/([a-z0-9]+)-(x64|arm64)\/primary-runtime\.zip$/u.exec(
      pathname,
    );
  if (archive)
    return `archives/${archive[1]}/${archive[2]}-${archive[3]}/primary-runtime.zip`;
  return null;
}

export async function readPublishedRuntimeFeedAsset(repositoryRoot, pathname) {
  const relativePath = runtimeFeedPathForRequest(pathname);
  if (!relativePath) return null;
  const publishedRoot = await resolvePublishedRuntimeFeedRoot(repositoryRoot);
  const repository = await resolveRepositoryRoot(repositoryRoot);
  const indexedArchive = await resolveIndexedArchiveAsset({
    repositoryRoot: repository,
    snapshotRoot: publishedRoot,
    relativePath,
  });
  if (indexedArchive) return indexedArchive;
  if (indexedArchive === null && isArchivePath(relativePath)) return null;

  const path = resolve(publishedRoot, relativePath);
  if (!isInside(publishedRoot, path))
    throw new Error("Runtime feed path escapes the repository.");
  const details = await lstat(path).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (!details) return null;
  if (!details.isFile()) {
    throw new Error("Runtime feed refuses a non-regular published asset.");
  }
  if (details.size <= 0)
    throw new Error("Runtime feed refuses an empty asset.");
  const metadata = !relativePath.endsWith(".zip");
  if (metadata && details.size > maxMetadataBytes) {
    throw new Error("Runtime feed metadata exceeds the permitted size.");
  }
  return {
    path,
    size: details.size,
    etag: `"${await sha256File(path)}"`,
    cacheControl: metadata ? "no-cache" : "public, max-age=31536000, immutable",
    contentType: relativePath.endsWith(".zip")
      ? "application/zip"
      : "application/json; charset=utf-8",
  };
}

/** Verify and stage immutable archives before atomically publishing LATEST.json. */
export async function publishRepository({
  repositoryRoot,
  stagedRoot,
  manifestPublicKeys,
  allowSyntheticTestOnly = false,
  allowCalibrationCandidate = false,
}) {
  const root = resolve(repositoryRoot);
  const staging = resolve(stagedRoot);
  if (!isInside(root, staging) || root === staging) {
    throw new Error(
      "Runtime feed staging directory must live beneath its repository root.",
    );
  }
  const manifest = await validateReleaseTree(staging, {
    manifestPublicKeys,
    allowSyntheticTestOnly,
    allowCalibrationCandidate,
  });
  return withPublicationLock(root, async () => {
    await assertPublicationSequence(root, manifest);
    const currentIndex = await readCurrentDevelopmentArchiveIndex(root);
    const stagedArchives = await releaseArchiveAssetRecords(staging, manifest);
    const archiveIndex = mergeArchiveIndex(currentIndex, stagedArchives);
    await copyMissingArchives(root, stagedArchives);
    return publishSnapshot(root, manifest, archiveIndex);
  });
}

export const publishDevelopmentRepositorySnapshot = publishRepository;

export async function publishDevelopmentMetadataSnapshot({
  repositoryRoot,
  manifest,
  archiveIndex,
  manifestPublicKeys,
}) {
  const root = resolve(repositoryRoot);
  validateManifest(manifest, { manifestPublicKeys });
  return withPublicationLock(root, async () => {
    await assertPublicationSequence(root, manifest);
    const currentIndex = await readCurrentDevelopmentArchiveIndex(root);
    if (canonicalJson(currentIndex.archives) !== canonicalJson(archiveIndex.archives)) {
      throw new Error("Runtime feed metadata refresh must preserve the published archive index.");
    }
    return publishSnapshot(root, manifest, currentIndex);
  });
}

async function withPublicationLock(root, publish) {
  await mkdir(root, { recursive: true });
  const lock = resolve(root, ".publishing");
  await mkdir(lock).catch((error) => {
    if (error?.code === "EEXIST") {
      throw new Error("Runtime feed repository is locked by another publication.");
    }
    throw error;
  });
  try {
    return await publish();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

async function publishSnapshot(root, manifest, archiveIndex) {
  const snapshot = randomUUID();
  const next = resolve(root, snapshotDirectory, snapshot);
  const nextPointer = resolve(root, `.${publishedPointer}.${snapshot}`);
  try {
    await mkdir(resolve(next, manifest.channel), { recursive: true });
    await writeJsonFile(resolve(next, manifest.channel, "LATEST.json"), manifest);
    await writeJsonFile(resolve(next, ARCHIVE_INDEX_PATH), {
      schemaVersion: archiveIndex.schemaVersion,
      generatedAt: archiveIndex.generatedAt,
      archives: archiveIndex.archives,
    });
    await validateDevelopmentArchiveIndex(root, {
      archives: archiveIndex.archives,
      manifest,
    });
    await writeJsonFile(nextPointer, { snapshot });
    await rename(nextPointer, resolve(root, publishedPointer));
  } catch (error) {
    await rm(nextPointer, { force: true }).catch(() => {});
    await rm(next, { recursive: true, force: true }).catch(() => {});
    throw error;
  }
  return next;
}

export async function loadPublishedRuntimeFeedSnapshot({
  repositoryRoot,
  manifestPublicKeys,
  previousSnapshot,
}) {
  const root = await resolveRepositoryRoot(repositoryRoot);
  const snapshotRoot = await resolvePublishedRuntimeFeedRoot(root);
  const manifest = await validateReleaseManifest(snapshotRoot, { manifestPublicKeys });
  if (previousSnapshot) assertPublicationOrder(previousSnapshot.manifest, manifest);
  const archiveIndex = await readDevelopmentArchiveIndex(snapshotRoot);
  if (!archiveIndex) {
    throw new Error("Runtime feed development snapshot misses index.");
  }
  const archiveRecords = await validateDevelopmentArchiveIndex(root, {
    archives: archiveIndex.archives,
    manifest,
    previousSnapshot,
  });
  return Object.freeze({
    id: snapshotRoot,
    repositoryRoot: root,
    snapshotRoot,
      manifest,
    archiveIndex: Object.freeze({
      schemaVersion: archiveIndex.schemaVersion,
      generatedAt: archiveIndex.generatedAt,
      archives: Object.freeze(archiveIndex.archives.map(Object.freeze)),
    }),
    archiveRecords,
  });
}

export async function readPublishedRuntimeFeedSnapshotAsset(snapshot, pathname) {
  const relativePath = runtimeFeedPathForRequest(pathname);
  if (!relativePath) return null;
  const archive = snapshot.archiveRecords?.get(relativePath);
  const isArchive = isArchivePath(relativePath);
  if (isArchive && !archive) return null;
  const path = archive
    ? archive.path
    : resolve(snapshot.snapshotRoot, relativePath);
  const root = archive ? snapshot.repositoryRoot : snapshot.snapshotRoot;
  if (!isInside(root, path)) {
    throw new Error("Runtime feed path escapes the adopted snapshot.");
  }
  const details = await lstat(path).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (!details) return null;
  if (!details.isFile() || details.size <= 0) {
    throw new Error("Runtime feed refuses a non-regular published asset.");
  }
  if (archive && details.size !== archive.sizeBytes) {
    throw new Error("Runtime feed adopted archive size no longer matches.");
  }
  if (!archive && details.size > maxMetadataBytes) {
    throw new Error("Runtime feed metadata exceeds the permitted size.");
  }
  return {
    path,
    size: details.size,
    etag: archive ? `"${archive.sha256}"` : `"${await sha256File(path)}"`,
    cacheControl: archive
      ? "public, max-age=31536000, immutable"
      : "no-cache",
    contentType: archive ? "application/zip" : "application/json; charset=utf-8",
  };
}

async function assertPublicationSequence(root, manifest) {
  const published = await resolvePublishedRuntimeFeedRoot(root);
  if (published === await resolveRepositoryRoot(root)) return;
  const current = await readReleaseManifest(published);
  assertPublicationOrder(current, manifest);
}

function assertPublicationOrder(current, next) {
  if (current.channel !== next.channel || next.sequence < current.sequence ||
      (next.sequence === current.sequence && canonicalJson(current) !== canonicalJson(next))) {
    throw new Error("Runtime feed must publish a higher sequence when the signed manifest changes.");
  }
}

async function resolveIndexedArchiveAsset({
  repositoryRoot,
  snapshotRoot,
  relativePath,
}) {
  if (!isArchivePath(relativePath)) return undefined;
  const index = await readDevelopmentArchiveIndex(snapshotRoot);
  if (!index) return undefined;
  const archive = index.records.get(relativePath);
  if (!archive) return null;
  const path = resolve(repositoryRoot, archive.relativePath);
  if (!isInside(repositoryRoot, path)) {
    throw new Error("Runtime feed indexed archive escapes repository.");
  }
  const details = await lstat(path).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (!details) return null;
  if (!details.isFile()) {
    throw new Error("Runtime feed refuses a non-regular published asset.");
  }
  if (details.size !== archive.sizeBytes) {
    throw new Error("Runtime feed indexed archive size does not match.");
  }
  return {
    path,
    size: details.size,
    etag: `"${archive.sha256}"`,
    cacheControl: "public, max-age=31536000, immutable",
    contentType: "application/zip",
  };
}

async function readCurrentDevelopmentArchiveIndex(repositoryRoot) {
  const current = await resolvePublishedRuntimeFeedRoot(repositoryRoot);
  const index = await readDevelopmentArchiveIndex(current);
  if (!index) {
    return {
      schemaVersion: 1,
      generatedAt: new Date(0).toISOString(),
      archives: [],
      records: new Map(),
    };
  }
  await validateDevelopmentArchiveIndex(repositoryRoot, {
    archives: index.archives,
  });
  return index;
}

async function readDevelopmentArchiveIndex(snapshotRoot) {
  const path = resolve(snapshotRoot, ARCHIVE_INDEX_PATH);
  const details = await lstat(path).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (!details) return null;
  if (!details.isFile()) {
    throw new Error("Runtime feed archive index must be a regular file.");
  }
  if (details.size <= 0 || details.size > maxMetadataBytes) {
    throw new Error("Runtime feed archive index is empty or oversized.");
  }
  const index = JSON.parse(await readFile(path, "utf8"));
  if (
    !hasExactlyKeys(index, archiveIndexKeys) ||
    index.schemaVersion !== 1 ||
    typeof index.generatedAt !== "string" ||
    !Number.isFinite(Date.parse(index.generatedAt)) ||
    !Array.isArray(index.archives)
  ) {
    throw new Error("Runtime feed archive index is invalid.");
  }
  const records = new Map();
  for (const archive of index.archives) {
    if (
      !hasExactlyKeys(archive, archiveIndexEntryKeys) ||
      !isArchivePath(archive.relativePath) ||
      typeof archive.version !== "string" ||
      archive.version.length === 0 ||
      typeof archive.target !== "string" ||
      !requiredTargets.includes(archive.target) ||
      archive.relativePath !==
        `archives/${archive.version}/${archive.target}/primary-runtime.zip` ||
      !Number.isSafeInteger(archive.sizeBytes) ||
      archive.sizeBytes <= 0 ||
      !isSha256(archive.sha256)
    ) {
      throw new Error("Runtime feed archive index has an invalid entry.");
    }
    if (records.has(archive.relativePath)) {
      throw new Error("Runtime feed archive index has a duplicate entry.");
    }
    records.set(archive.relativePath, archive);
  }
  return { ...index, records };
}

async function validateDevelopmentArchiveIndex(
  repositoryRoot,
  { archives, manifest, previousSnapshot } = {},
) {
  const root = resolve(repositoryRoot);
  const releases = manifest
    ? new Map(
        manifest.releases.map((release) => [
          `${release.version}/${release.platform}-${release.arch}`,
          release,
        ]),
      )
    : null;
  const manifestArchivePaths = manifest
    ? new Set(
        manifest.releases.map((release) => {
          const target = `${release.platform}-${release.arch}`;
          return `archives/${release.version}/${target}/primary-runtime.zip`;
        }),
      )
    : null;
  const archiveRecords = new Map();
  for (const archive of archives) {
    const path = resolve(root, archive.relativePath);
    if (!isInside(root, path)) {
      throw new Error("Runtime feed indexed archive escapes repository.");
    }
    if (releases) {
      const release = releases.get(`${archive.version}/${archive.target}`);
      if (
        release &&
        (release.archiveSizeBytes !== archive.sizeBytes ||
          release.archiveSha256 !== archive.sha256)
      ) {
        throw new Error(
          "Runtime feed archive index does not match the manifest.",
        );
      }
    }
    const details = await lstat(path);
    if (!details.isFile() || details.size !== archive.sizeBytes) {
      throw new Error("Runtime feed indexed archive size does not match.");
    }
    const previous = previousSnapshot?.archiveRecords?.get(
      archive.relativePath,
    );
    if (
      previous &&
      (previous.sha256 !== archive.sha256 ||
        previous.sizeBytes !== archive.sizeBytes)
    ) {
      throw new Error(
        `Runtime feed immutable archive ${archive.version}/${archive.target} changed in the archive index.`,
      );
    }
    const needsSha256 = previousSnapshot
      ? !previous
      : manifestArchivePaths?.has(archive.relativePath) === true;
    if (needsSha256 && (await sha256File(path)) !== archive.sha256) {
      throw new Error("Runtime feed indexed archive SHA256 does not match.");
    }
    archiveRecords.set(archive.relativePath, {
      relativePath: archive.relativePath,
      version: archive.version,
      target: archive.target,
      sizeBytes: archive.sizeBytes,
      sha256: archive.sha256,
      path,
    });
  }
  if (releases) {
    for (const release of manifest.releases) {
      const target = `${release.platform}-${release.arch}`;
      const relativePath = `archives/${release.version}/${target}/primary-runtime.zip`;
      if (!archiveRecords.has(relativePath)) {
        throw new Error("Runtime feed archive index is missing a manifest release.");
      }
    }
  }
  return archiveRecords;
}

function mergeArchiveIndex(currentIndex, stagedArchives) {
  const records = new Map();
  for (const archive of currentIndex.archives) {
    records.set(archive.relativePath, archive);
  }
  for (const archive of stagedArchives.values()) {
    const existing = records.get(archive.relativePath);
    if (existing && existing.sha256 !== archive.sha256) {
      throw new Error(
        `Runtime feed immutable archive ${archive.version}/${archive.target} is already published with a different SHA256.`,
      );
    }
    records.set(archive.relativePath, archiveIndexEntry(archive));
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    archives: [...records.values()].sort((a, b) =>
      a.relativePath.localeCompare(b.relativePath),
    ),
  };
}

async function copyMissingArchives(repositoryRoot, archives) {
  for (const archive of archives.values()) {
    const destination = resolve(repositoryRoot, archive.relativePath);
    if (!isInside(resolve(repositoryRoot), destination)) {
      throw new Error("Runtime feed archive escapes the repository.");
    }
    const existing = await lstat(destination).catch((error) => {
      if (error?.code === "ENOENT") return null;
      throw error;
    });
    if (existing) {
      if (!existing.isFile() || existing.size !== archive.sizeBytes) {
        throw new Error(
          `Runtime feed immutable archive ${archive.version}/${archive.target} is already published with a different size.`,
        );
      }
      const existingSha256 = await sha256File(destination);
      if (existingSha256 !== archive.sha256) {
        throw new Error(
          `Runtime feed immutable archive ${archive.version}/${archive.target} is already published with a different SHA256.`,
        );
      }
      await copyMissingDevelopmentEvidence({
        sourceRoot: dirname(archive.sourcePath),
        destinationRoot: dirname(destination),
      });
      continue;
    }
    await mkdir(dirname(destination), { recursive: true });
    const temporary = resolve(
      dirname(destination),
      `.primary-runtime.${process.pid}.${Date.now()}.${Math.random()
        .toString(16)
        .slice(2)}.tmp`,
    );
    try {
      await copyFile(archive.sourcePath, temporary);
      if ((await sha256File(temporary)) !== archive.sha256) {
        throw new Error(
          `Runtime feed archive ${archive.version}/${archive.target} changed while copying.`,
        );
      }
      try {
        await link(temporary, destination);
      } catch (error) {
        if (error?.code !== "EEXIST" || (await sha256File(destination)) !== archive.sha256) throw error;
      }
    } finally {
      await rm(temporary, { force: true }).catch(() => {});
    }
    await copyMissingDevelopmentEvidence({
      sourceRoot: dirname(archive.sourcePath),
      destinationRoot: dirname(destination),
    });
  }
}

async function copyMissingDevelopmentEvidence({ sourceRoot, destinationRoot }) {
  const entries = await readdir(sourceRoot, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === "primary-runtime.zip") continue;
    const source = resolve(sourceRoot, entry.name);
    const destination = resolve(destinationRoot, entry.name);
    if (!isInside(sourceRoot, source) || !isInside(destinationRoot, destination)) {
      throw new Error("Runtime feed evidence path escapes the archive directory.");
    }
    const sourceDetails = await lstat(source);
    if (entry.name === "evidence" && sourceDetails.isDirectory()) {
      const existingDirectory = await lstat(destination).catch((error) => {
        if (error?.code === "ENOENT") return null;
        throw error;
      });
      if (existingDirectory && !existingDirectory.isDirectory()) {
        throw new Error("Runtime feed refuses non-directory published evidence.");
      }
      await mkdir(destination, { recursive: true });
      for (const evidenceEntry of await readdir(source, { withFileTypes: true })) {
        const evidenceSource = resolve(source, evidenceEntry.name);
        const evidenceDestination = resolve(destination, evidenceEntry.name);
        if (
          !isInside(source, evidenceSource) ||
          !isInside(destination, evidenceDestination) ||
          !(await lstat(evidenceSource)).isFile()
        ) {
          throw new Error("Runtime feed refuses non-regular archive evidence.");
        }
        await copyMissingDevelopmentEvidenceFile(evidenceSource, evidenceDestination);
      }
      continue;
    }
    if (!sourceDetails.isFile()) {
      throw new Error("Runtime feed refuses non-regular archive evidence.");
    }
    await copyMissingDevelopmentEvidenceFile(source, destination);
  }
}

async function copyMissingDevelopmentEvidenceFile(source, destination) {
  const existing = await lstat(destination).catch((error) => {
    if (error?.code === "ENOENT") return null;
    throw error;
  });
  if (existing) {
    if (!existing.isFile()) {
      throw new Error("Runtime feed refuses non-regular published evidence.");
    }
    return;
  }
  await copyFile(source, destination);
}

async function releaseArchiveAssetRecords(root, manifest) {
  const records = new Map();
  for (const release of manifest.releases) {
    const { version, archiveSha256 } = release;
    const target = `${release.platform}-${release.arch}`;
    const relativePath = `archives/${version}/${target}/primary-runtime.zip`;
    const sourcePath = resolve(root, relativePath);
    const details = await lstat(sourcePath);
    records.set(relativePath, {
      relativePath,
      version,
      target,
      sourcePath,
      sizeBytes: details.size,
      sha256: archiveSha256,
    });
  }
  return records;
}

function archiveIndexEntry(archive) {
  return {
    relativePath: archive.relativePath,
    version: archive.version,
    target: archive.target,
    sizeBytes: archive.sizeBytes,
    sha256: archive.sha256,
  };
}

async function writeJsonFile(path, value) {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`);
}

export async function readReleaseManifest(root) {
  const manifests = [];
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || !isChannel(entry.name)) continue;
    const path = resolve(root, entry.name, "LATEST.json");
    const source = await readRegularFile(path, "channel manifest", maxMetadataBytes).catch((error) => {
      if (error?.code === "ENOENT") return undefined;
      throw error;
    });
    if (!source) continue;
    const manifest = JSON.parse(source);
    if (manifest?.channel !== entry.name) throw new Error("Runtime feed manifest channel differs from its path.");
    manifests.push(manifest);
  }
  if (manifests.length !== 1) throw new Error("Runtime feed requires one signed channel manifest.");
  return manifests[0];
}

export async function resolvePublishedRuntimeFeedRoot(repositoryRoot) {
  const root = await resolveRepositoryRoot(repositoryRoot);
  const pointer = await readRegularFile(resolve(root, publishedPointer), "current pointer", 128)
    .catch((error) => {
      if (error?.code === "ENOENT") return undefined;
      throw error;
    });
  if (pointer !== undefined) {
    const selection = JSON.parse(pointer);
    if (
      !hasExactlyKeys(selection, ["snapshot"]) ||
      typeof selection.snapshot !== "string" ||
      !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u.test(selection.snapshot)
    ) {
      throw new Error("Runtime feed current pointer has an invalid snapshot ID.");
    }
    const snapshot = resolve(root, snapshotDirectory, selection.snapshot);
    if (!(await lstat(snapshot)).isDirectory() || (await realpath(snapshot)) !== snapshot) {
      throw new Error("Runtime feed current pointer must reference an immutable snapshot directory.");
    }
    return snapshot;
  }

  // Existing development profiles may retain a snapshot published before current.json.
  const current = resolve(root, "current");
  try {
    const details = await lstat(current);
    if (!details.isSymbolicLink() && !details.isDirectory()) return root;
    const published = await realpath(current);
    return isInside(root, published) ? published : root;
  } catch (error) {
    if (error?.code === "ENOENT") return root;
    throw error;
  }
}

async function resolveRepositoryRoot(repositoryRoot) {
  const configuredRoot = resolve(repositoryRoot);
  // macOS can present /var as an alias for /private/var. Compare snapshot
  // directories against the canonical repository root.
  return realpath(configuredRoot).catch((error) => {
    if (error?.code === "ENOENT") return configuredRoot;
    throw error;
  });
}

async function validateReleaseManifest(root, options) {
  return validateManifest(await readReleaseManifest(root), options);
}

function validateManifest(manifest, { manifestPublicKeys, allowCalibrationCandidate = false } = {}) {
  if (
    !hasExactlyKeys(manifest, manifestKeys) ||
    manifest.schemaVersion !== 1 ||
    !isChannel(manifest.channel) ||
    !isPositiveInteger(manifest.sequence) ||
    !isValidMetadataWindow(manifest) ||
    !isKeyId(manifest.keyId) ||
    !isBase64(manifest.signature) ||
    !Array.isArray(manifest.releases) ||
    manifest.releases.length !== (allowCalibrationCandidate ? 1 : requiredTargets.length)
  ) {
    throw new Error(
      "Runtime feed manifest is invalid or does not contain the complete matrix.",
    );
  }
  if (manifestPublicKeys) verifyFeedMetadataSignature(manifest, manifestPublicKeys, "manifest");
  const seenTargets = new Set();
  for (const release of manifest.releases) {
    if (
      !release ||
      typeof release !== "object" ||
      !hasExactlyKeys(release, manifestReleaseKeys) ||
      typeof release.platform !== "string" ||
      typeof release.arch !== "string" ||
      typeof release.version !== "string" ||
      !/^[A-Za-z0-9][A-Za-z0-9._+-]*$/u.test(release.version) ||
      release.archiveFormat !== "zip" ||
      typeof release.archiveUrl !== "string" ||
      !release.archiveSha256 ||
      !/^[a-f0-9]{64}$/u.test(release.archiveSha256) ||
      !Number.isSafeInteger(release.archiveSizeBytes) ||
      release.archiveSizeBytes <= 0 ||
      !isReleaseBudget(release.budget) ||
      release.archiveSizeBytes > release.budget.maxArchiveBytes
    ) {
      throw new Error("Runtime feed manifest has an invalid release.");
    }
    const target = `${release.platform}-${release.arch}`;
    if (!requiredTargets.includes(target) || seenTargets.has(target)) {
      throw new Error(
        "Runtime feed manifest has a duplicate or unsupported target.",
      );
    }
    validateImmutableArchiveUrl(release, target);
    seenTargets.add(target);
  }
  return manifest;
}

function validateImmutableArchiveUrl(release, target) {
  const archiveUrl = new URL(release.archiveUrl);
  const expectedPath = `${FEED_ROOT}/archives/${release.version}/${target}/primary-runtime.zip`;
  if (
    archiveUrl.protocol !== "https:" ||
    archiveUrl.username ||
    archiveUrl.password ||
    archiveUrl.hash ||
    archiveUrl.search ||
    archiveUrl.pathname !== expectedPath
  ) {
    throw new Error(
      `Runtime feed release ${target} has an invalid immutable archive URL.`,
    );
  }
}

export async function validateReleaseTree(
  root,
  { manifestPublicKeys, allowSyntheticTestOnly = false, allowCalibrationCandidate = false } = {},
) {
  const manifest = await validateReleaseManifest(root, { manifestPublicKeys, allowCalibrationCandidate });
  for (const release of manifest.releases) {
    const target = `${release.platform}-${release.arch}`;
    await validateReleaseArchiveAndProvenance({
      root,
      manifest,
      release,
      target,
      allowSyntheticTestOnly,
      allowCalibrationCandidate,
    });
  }
  return manifest;
}

async function validateReleaseArchiveAndProvenance({
  root,
  manifest,
  release,
  target,
  allowSyntheticTestOnly,
  allowCalibrationCandidate,
}) {
  const archivePath = resolve(
    root,
    "archives",
    release.version,
    target,
    "primary-runtime.zip",
  );
  if (!isInside(resolve(root), archivePath)) {
    throw new Error("Runtime feed archive escapes the staging tree.");
  }
  const archive = await lstat(archivePath);
  if (!archive.isFile() || archive.size !== release.archiveSizeBytes) {
    throw new Error(
      `Runtime feed release ${target} archive size does not match the manifest.`,
    );
  }
  const archiveSha256 = await sha256File(archivePath);
  if (archiveSha256 !== release.archiveSha256) {
    throw new Error(
      `Runtime feed release ${target} archive SHA256 does not match the manifest.`,
    );
  }

  const provenancePath = resolve(
    root,
    "archives",
    release.version,
    target,
    "provenance.json",
  );
  if (!isInside(resolve(root), provenancePath)) {
    throw new Error("Runtime feed provenance escapes the staging tree.");
  }
  const provenance = JSON.parse(
    await readRegularFile(provenancePath, `Runtime feed ${target} provenance`),
  );
  if (
    allowCalibrationCandidate &&
    provenance?.releaseClass !== "engineering-candidate"
  ) {
    throw new Error(
      `Runtime feed release ${target} is not a P1a calibration candidate.`,
    );
  }
  if (provenance?.syntheticTestOnly === true) {
    if (!allowSyntheticTestOnly) {
      throw new Error(
        `Runtime feed release ${target} is synthetic and cannot enter engineering staging.`,
      );
    }
    if (
      provenance.schemaVersion !== provenanceSchema ||
      provenance.target !== target ||
      provenance.version !== release.version ||
      provenance.archiveSha256 !== archiveSha256 ||
      provenance.archiveSizeBytes !== archive.size ||
      !isSha256(provenance.sourceLockSha256) ||
      !isSha256(provenance.runtimeManifestSha256) ||
      !isSha256(provenance.canonicalFileManifestSha256)
    ) {
      throw new Error(
        `Runtime feed synthetic release ${target} has incomplete provenance.`,
      );
    }
    return;
  }
  if (provenance?.releaseClass === "engineering-candidate") {
    if (!allowCalibrationCandidate) {
      throw new Error(
        `Runtime feed release ${target} is a P1a calibration candidate and cannot enter engineering staging.`,
      );
    }
    if (
      provenance.schemaVersion !== provenanceSchema ||
      provenance.target !== target ||
      provenance.bundleVersion !== release.version ||
      provenance.archiveSha256 !== archiveSha256 ||
      provenance.archiveSizeBytes !== archive.size ||
      provenance.productionTrust !== false ||
      !isSha256(provenance.sourceLockSha256) ||
      !isSha256(provenance.toolchainsLockSha256) ||
      !isSha256(provenance.inputManifestSha256) ||
      !isSha256(provenance.hardLimitsSha256) ||
      !isSha256(provenance.runtimeManifestSha256) ||
      !isSha256(provenance.canonicalFileManifestSha256)
    ) {
      throw new Error(
        `Runtime feed P1a calibration candidate ${target} has incomplete provenance.`,
      );
    }
    return;
  }
  if (
    !provenance ||
    typeof provenance !== "object" ||
    provenance.schemaVersion !== provenanceSchema ||
    provenance.target !== target ||
    provenance.bundleVersion !== release.version ||
    provenance.archiveSha256 !== archiveSha256 ||
    provenance.releaseClass !== "engineering-final-candidate" ||
    provenance.productionTrust !== false ||
    !isSha256(provenance.sourceLockSha256) ||
    !isSha256(provenance.toolchainsLockSha256) ||
    !isSha256(provenance.inputManifestSha256) ||
    !isSha256(provenance.inputFileManifestSha256) ||
    !isSha256(provenance.hardLimitsSha256) ||
    !isSha256(provenance.runtimeManifestSha256) ||
    !isSha256(provenance.canonicalFileManifestSha256) ||
    !isSha256(provenance.sbomSha256) ||
    !isSha256(provenance.noticesSha256) ||
    !isSha256(provenance.componentSmokeSha256) ||
    (provenance.patchSha256 !== undefined &&
      !isSha256(provenance.patchSha256)) ||
    !isSha256(provenance.reviewedBudgetSha256) ||
    !isSha256(provenance.performanceReportSha256) ||
    !provenance.builderIdentity ||
    typeof provenance.builderIdentity !== "object"
  ) {
    throw new Error(
      `Runtime feed release ${target} has incomplete provenance.`,
    );
  }
}

async function sha256File(path) {
  return createHash("sha256")
    .update(await readFile(path))
    .digest("hex");
}

async function readRegularFile(path, label, maxBytes = maxMetadataBytes) {
  const details = await lstat(path);
  if (!details.isFile()) {
    throw new Error(`Runtime feed ${label} must be a regular file.`);
  }
  if (details.size > maxBytes) throw new Error(`Runtime feed ${label} is oversized.`);
  return readFile(path, "utf8");
}

function isInside(root, candidate) {
  const diff = relative(root, candidate);
  return (
    diff !== "" &&
    !diff.startsWith("..") &&
    !isAbsolute(diff) &&
    !diff.split(sep).includes("..")
  );
}

function isSha256(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}

function hasExactlyKeys(value, expected) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const actual = Object.keys(value).sort();
  return (
    actual.length === expected.length &&
    actual.every((key, index) => key === [...expected].sort()[index])
  );
}

function isPositiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isReleaseBudget(value) {
  if (!hasExactlyKeys(value, releaseBudgetKeys)) return false;
  if (releaseBudgetKeys.some((key) => !isPositiveInteger(value[key])))
    return false;
  if (value.maxArchiveBytes > 2 * 1024 * 1024 * 1024) return false;
  if (value.maxUnpackedBytes > 8 * 1024 * 1024 * 1024) return false;
  return (
    value.minimumFreeDiskBytes >=
    Math.ceil((value.maxArchiveBytes + 2 * value.maxUnpackedBytes) * 1.15)
  );
}

function isArchivePath(value) {
  return (
    typeof value === "string" &&
    /^archives\/[^/]+\/(?:darwin|win32|linux)-(?:x64|arm64)\/primary-runtime\.zip$/u.test(
      value,
    )
  );
}

function isChannel(value) {
  return (
    typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/u.test(value)
  );
}

function isValidMetadataWindow(value) {
  if (
    typeof value.issuedAt !== "string" ||
    typeof value.expiresAt !== "string"
  ) {
    return false;
  }
  const issuedAt = Date.parse(value.issuedAt);
  const expiresAt = Date.parse(value.expiresAt);
  return (
    Number.isFinite(issuedAt) &&
    Number.isFinite(expiresAt) &&
    expiresAt > issuedAt
  );
}

function isKeyId(value) {
  return typeof value === "string" && value.length > 0;
}

function isBase64(value) {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9+/]+={0,2}$/u.test(value) &&
    Buffer.from(value, "base64").byteLength > 0
  );
}
