import { createHash, createPublicKey, randomUUID, sign, verify } from "node:crypto";
import { constants, createReadStream } from "node:fs";
import {
  chmod,
  copyFile,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";

export const FEED_ROOT = "/v1/runtime";
export const requiredTargets = Object.freeze([
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "linux-x64",
]);
const manifestKeys = ["schemaVersion", "sequence", "channel", "keyId", "releases", "signature"];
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
  const key = Object.hasOwn(publicKeys, value.keyId) ? publicKeys[value.keyId] : undefined;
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
  if (manifest) return manifest[1] + "/LATEST.json";
  const archive = /^\/v1\/runtime\/archives\/([A-Za-z0-9][A-Za-z0-9._+-]*)\/([a-z0-9-]+)\/primary-runtime\.zip$/u.exec(pathname);
  if (!archive || !requiredTargets.includes(archive[2])) return null;
  return pathname.slice(FEED_ROOT.length + 1);
}

export function normalizeFeedOrigin(value) {
  const origin = new URL(value);
  if (origin.protocol !== "https:" || origin.username || origin.password ||
      origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("Primary Runtime Feed requires an exact HTTPS origin.");
  }
  return origin.origin;
}

export function makeRuntimeRelease({ target, version, sizeBytes, sha256, budget, origin }) {
  const [platform, arch] = target.split("-");
  return {
    platform,
    arch,
    version,
    archiveFormat: "zip",
    archiveUrl: normalizeFeedOrigin(origin) + FEED_ROOT + "/archives/" + version + "/" + target + "/primary-runtime.zip",
    archiveSizeBytes: sizeBytes,
    archiveSha256: sha256,
    budget,
  };
}

// Only LATEST.json controls discovery. Old archives remain independently addressable.
export async function publishRuntimeFeed({
  repositoryRoot,
  channel,
  signing,
  sequenceFloor = 0,
  allowSingleTarget = false,
  selectBatch,
  checkArchives,
  recordPublication,
}) {
  if (!isChannel(channel) || !isKeyId(signing.keyId)) {
    throw new Error("Primary Runtime Feed channel or key ID is invalid.");
  }
  const root = resolve(repositoryRoot);
  const manifestOptions = { allowSingleTarget: channel === "engineering" && allowSingleTarget };
  const initial = await readCurrentManifest(root, channel, signing.publicKeys, manifestOptions);
  const batch = await selectBatch();
  const releases = batch.releases;
  const targetCount = manifestOptions.allowSingleTarget ? 1 : requiredTargets.length;
  if (!Array.isArray(releases) || releases.length !== targetCount) {
    throw new Error("Primary Runtime publication requires all four targets.");
  }
  validateReleases(releases);
  await ensureArchives(root, releases, batch.loadArchive);
  await checkArchives?.(releases);

  return withPublicationLock(root, async () => {
    const current = await readCurrentManifest(root, channel, signing.publicKeys, manifestOptions);
    if (current?.manifest.keyId === signing.keyId &&
        canonicalJson(current.manifest.releases) === canonicalJson(releases)) {
      const result = { ...current, changed: false };
      await recordPublication?.(batch, result);
      return result;
    }
    if (current?.manifestSha256 !== initial?.manifestSha256) {
      throw new Error("Primary Runtime publication changed during import. Select the batch again.");
    }
    const sequence = Math.max(current?.manifest.sequence ?? 0, sequenceFloor) + 1;
    if (!isPositiveInteger(sequence)) throw new Error("Primary Runtime manifest sequence is exhausted.");
    const manifest = signFeedMetadata(
      { schemaVersion: 1, sequence, channel, keyId: signing.keyId, releases },
      signing.privateKey,
    );
    verifyFeedMetadataSignature(manifest, signing.publicKeys, "manifest");
    const bytes = jsonBytes(manifest);
    const result = { manifest, manifestSha256: sha256(bytes), changed: true };
    await recordPublication?.(batch, result);
    await writeFileAtomic(join(root, channel, "LATEST.json"), bytes, 0o644);
    return result;
  });
}

// Test fixtures already have a signed manifest and a chosen sequence for A/B transitions.
export async function publishStagedRuntimeFixture({
  repositoryRoot,
  stagedRoot,
  manifestPublicKeys,
  allowCalibrationCandidate = false,
  allowSyntheticTestOnly = false,
}) {
  const root = resolve(repositoryRoot);
  const channels = (await readdir(stagedRoot, { withFileTypes: true }))
    .filter((entry) => entry.isDirectory() && isChannel(entry.name));
  const candidates = [];
  for (const channel of channels) {
    const path = join(stagedRoot, channel.name, "LATEST.json");
    const bytes = await readIfPresent(path);
    if (bytes) candidates.push({ bytes, channel: channel.name });
  }
  if (candidates.length !== 1) throw new Error("Runtime fixture requires one signed manifest.");
  const { bytes, channel } = candidates[0];
  const manifest = JSON.parse(bytes);
  if (manifest.channel !== channel) throw new Error("Runtime fixture manifest channel is invalid.");
  return publishSignedRuntimeFixture({
    repositoryRoot: root,
    manifest,
    manifestPublicKeys,
    allowCalibrationCandidate,
    allowSyntheticTestOnly,
    loadArchive: (release, scratch) => copyFile(
      join(stagedRoot, archiveRelativePath(release)), join(scratch, "primary-runtime.zip"), constants.COPYFILE_FICLONE,
    ),
  });
}

export async function publishSignedRuntimeFixture({
  repositoryRoot,
  manifest,
  manifestPublicKeys,
  loadArchive,
  allowCalibrationCandidate = false,
  allowSyntheticTestOnly = false,
}) {
  const channel = manifest?.channel;
  if (channel !== "engineering" &&
      !(channel === "p3b-calibration" && allowCalibrationCandidate) &&
      !(channel === "synthetic-test" && allowSyntheticTestOnly)) {
    throw new Error("Runtime fixture publication requires a test-only channel.");
  }
  const options = { allowSingleTarget: channel === "p3b-calibration" };
  validateManifest(manifest, manifestPublicKeys, options);
  const root = resolve(repositoryRoot);
  await ensureArchives(root, manifest.releases, loadArchive);
  const bytes = jsonBytes(manifest);
  await withPublicationLock(root, async () => {
    const current = await readCurrentManifest(root, channel, manifestPublicKeys, options);
    if (current?.manifestSha256 === sha256(bytes)) return;
    if (current && current.manifest.sequence >= manifest.sequence) {
      throw new Error("Primary Runtime publication must advance the manifest sequence.");
    }
    await writeFileAtomic(join(root, channel, "LATEST.json"), bytes, 0o644);
  });
  return root;
}

async function ensureArchives(root, releases, loadArchive) {
  await mkdir(root, { recursive: true });
  for (const release of releases) {
    const path = join(root, archiveRelativePath(release));
    if (await checkArchive(path, release)) continue;
    const scratch = await mkdtemp(join(root, ".import-"));
    const incoming = join(scratch, "primary-runtime.zip");
    try {
      if (!loadArchive) {
        throw new Error("Primary Runtime archive is missing at " + archiveRelativePath(release) + ".");
      }
      await loadArchive(release, scratch);
      if (!(await checkArchive(incoming, release))) {
        throw new Error("Primary Runtime import did not produce " + archiveRelativePath(release) + ".");
      }
      await chmod(incoming, 0o644);
      await ensureServedDirectory(dirname(path));
      // A concurrent importer can win the link. The existing bytes must still match.
      try {
        await link(incoming, path);
      } catch (error) {
        if (error.code !== "EEXIST" || !(await checkArchive(path, release))) throw error;
      }
    } finally {
      await rm(scratch, { recursive: true, force: true });
    }
  }
}

async function checkArchive(path, release) {
  const status = await lstat(path).catch((error) => {
    if (error.code === "ENOENT") return undefined;
    throw error;
  });
  if (!status) return false;
  if (!status.isFile() || status.size !== release.archiveSizeBytes ||
      (await sha256File(path)) !== release.archiveSha256) {
    throw new Error("Primary Runtime archive size or SHA-256 mismatch at " + archiveRelativePath(release) + ".");
  }
  return true;
}

function archiveRelativePath(release) {
  return new URL(release.archiveUrl).pathname.slice(FEED_ROOT.length + 1);
}

async function readCurrentManifest(root, channel, publicKeys, options) {
  const bytes = await readIfPresent(join(root, channel, "LATEST.json"));
  if (!bytes) return undefined;
  const manifest = validateManifest(JSON.parse(bytes), publicKeys, options);
  if (manifest.channel !== channel) throw new Error("Published Runtime manifest channel is invalid.");
  return { manifest, manifestSha256: sha256(bytes) };
}

async function withPublicationLock(root, task) {
  const lock = join(root, ".publish-lock");
  try {
    await mkdir(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    throw new Error("Primary Runtime publication lock is occupied at " + lock +
      ". If the publisher was interrupted, confirm that all publishers have stopped before removing the empty lock directory.");
  }
  try {
    return await task();
  } finally {
    await rm(lock, { recursive: true });
  }
}

export async function writeFileAtomic(path, bytes, mode) {
  if (mode === 0o644) await ensureServedDirectory(dirname(path));
  else await mkdir(dirname(path), { recursive: true });
  const temporary = join(dirname(path), "." + randomUUID() + ".tmp");
  try {
    await writeFile(temporary, bytes, { mode, flag: "wx" });
    await chmod(temporary, mode);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

async function ensureServedDirectory(path) {
  const created = await mkdir(path, { recursive: true });
  if (!created) return;
  // The publisher's umask can be stricter than the read-only Nginx mount.
  await chmod(created, 0o755);
  let directory = created;
  for (const segment of relative(created, path).split(sep).filter(Boolean)) {
    directory = join(directory, segment);
    await chmod(directory, 0o755);
  }
}

export async function readIfPresent(path) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error.code === "ENOENT") return undefined;
    throw error;
  }
}

export function jsonBytes(value) {
  return Buffer.from(JSON.stringify(value, null, 2) + "\n");
}

export function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

export async function sha256File(path) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

export function validateManifest(manifest, manifestPublicKeys, { allowSingleTarget = false } = {}) {
  if (
    !hasExactlyKeys(manifest, manifestKeys) ||
    manifest.schemaVersion !== 1 ||
    !isChannel(manifest.channel) ||
    !isPositiveInteger(manifest.sequence) ||
    !isKeyId(manifest.keyId) ||
    !isBase64(manifest.signature) ||
    !Array.isArray(manifest.releases) ||
    manifest.releases.length !== (allowSingleTarget ? 1 : requiredTargets.length)
  ) {
    throw new Error(
      "Runtime feed manifest is invalid or does not contain the complete matrix.",
    );
  }
  verifyFeedMetadataSignature(manifest, manifestPublicKeys, "manifest");
  validateReleases(manifest.releases);
  return manifest;
}

function validateReleases(releases) {
  const seenTargets = new Set();
  for (const release of releases) {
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

function isChannel(value) {
  return (
    typeof value === "string" && /^[a-z0-9][a-z0-9._-]{0,63}$/u.test(value)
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
