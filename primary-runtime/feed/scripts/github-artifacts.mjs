import { execFile } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { lstat, mkdir, open, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { promisify } from "node:util";
import { createInflateRaw } from "node:zlib";

import { sha256File } from "../src/repository.mjs";

const execFileAsync = promisify(execFile);
const downloadAttempts = 3;
const githubApiBaseUrl = "https://api.github.com";
const maxZipCentralDirectoryBytes = 64 * 1024 * 1024;
const maxGitHubApiArtifactRedirects = 3;
export const runtimeWorkflow = ".github/workflows/primary-runtime-build.yml";

export function assertGitHubRepository(repository) {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u.test(repository ?? "")) {
    throw new Error("Expected the GitHub Actions repository as OWNER/REPO.");
  }
}

export async function runCommand(command, args) {
  const result = await execFileAsync(command, args, {
    cwd: resolve(import.meta.dirname, "../../.."),
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  return result.stdout.trim();
}

export async function githubRepositoryForCurrentCheckout() {
  return parseGitHubRepository(await runCommand("git", ["remote", "get-url", "origin"]));
}

export function createGitHubRuntimeSource(repository) {
  assertGitHubRepository(repository);
  async function json(args) {
    try {
      return JSON.parse(await runCommand("gh", args));
    } catch {
      throw new Error("Unable to read Primary Runtime run metadata from GitHub. Check gh authentication and Actions access.");
    }
  }
  let authToken;
  async function download(artifact, directory, files) {
    authToken ??= await runCommand("gh", ["auth", "token", "--hostname", "github.com"]);
    const zipPath = join(directory, ".github-artifact.zip");
    console.info("Downloading " + artifact.name + ".");
    try {
      await retryPrimaryRuntimeArtifactDownload({
        artifactName: artifact.name,
        operation: () => downloadGitHubArtifactZip({
          githubRepository: repository,
          artifact,
          zipPath,
          authToken,
        }),
      });
      await extractSafeArtifactZip(zipPath, directory, files);
    } finally {
      await rm(zipPath, { force: true });
    }
  }
  return { json, download };
}

export function parseGitHubRepository(remoteUrl) {
  const source = remoteUrl?.trim();
  const match = source?.match(
    /^(?:https:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([^/\s]+)\/([^/\s]+?)(?:\.git)?$/u,
  );
  if (!match) {
    throw new Error("Primary Runtime feed import requires an origin remote hosted on github.com.");
  }
  if (
    !/^[A-Za-z0-9_.-]+$/u.test(match[1]) ||
    !/^[A-Za-z0-9_.-]+$/u.test(match[2])
  ) {
    throw new Error("Primary Runtime feed import found an invalid GitHub repository name.");
  }
  return `${match[1]}/${match[2]}`;
}

export async function retryPrimaryRuntimeArtifactDownload({
  artifactName,
  operation,
  attempts = downloadAttempts,
  sleep = delay,
  log = console.info,
}) {
  if (!Number.isSafeInteger(attempts) || attempts < 1) {
    throw new Error("Primary Runtime artifact download attempts must be a positive integer.");
  }
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      return await operation(attempt);
    } catch (error) {
      lastError = error;
      if (attempt === attempts) break;
      const retryDelayMs = 1_000 * 2 ** (attempt - 1);
      log(
        `Download of ${artifactName} failed (attempt ${attempt}/${attempts}); retrying in ${retryDelayMs / 1_000}s.`,
      );
      await sleep(retryDelayMs);
    }
  }
  throw new Error(
    `Failed to download ${artifactName} after ${attempts} attempts. Check your network and run the command again.`,
    { cause: lastError },
  );
}

export async function downloadGitHubArtifactZip({
  githubRepository,
  artifact,
  zipPath,
  authToken,
  fetchImpl = fetch,
  apiBaseUrl = githubApiBaseUrl,
}) {
  if (!authToken?.trim()) {
    throw new Error("Primary Runtime artifact download requires a GitHub auth token.");
  }
  if (!Number.isSafeInteger(artifact?.id) || artifact.id <= 0) {
    throw new Error("Primary Runtime artifact metadata is missing a GitHub artifact ID.");
  }
  const expectedSize = readArtifactSize(artifact);
  const expectedSha256 = readArtifactSha256Digest(artifact);
  await mkdir(resolve(zipPath, ".."), { recursive: true });

  const existingSize = await fileSize(zipPath);
  if (existingSize !== undefined) {
    if (expectedSize !== undefined && existingSize > expectedSize) {
      await rm(zipPath, { force: true });
    } else if (expectedSize !== undefined && existingSize === expectedSize) {
      await verifyCompleteArtifactZip(zipPath, artifact);
      return zipPath;
    }
  }

  const partialSize = (await fileSize(zipPath)) ?? 0;
  const signedUrl = await resolveArtifactDownloadUrl({
    githubRepository,
    artifactId: artifact.id,
    authToken,
    fetchImpl,
    apiBaseUrl,
  });
  const response = await fetchImpl(signedUrl, {
    headers: partialSize > 0 ? { Range: `bytes=${partialSize}-` } : {},
    redirect: "manual",
  });
  if (response.status === 416) {
    if (expectedSize !== undefined && partialSize === expectedSize) {
      await verifyCompleteArtifactZip(zipPath, artifact);
      return zipPath;
    }
    throw new Error("Primary Runtime artifact range was rejected before the ZIP was complete.");
  }
  if (response.status === 206) {
    const range = parseContentRange(response.headers.get("content-range"));
    if (!range || range.start !== partialSize) {
      throw new Error("Primary Runtime artifact resume response has an invalid Content-Range.");
    }
    if (expectedSize !== undefined && range.size !== expectedSize) {
      throw new Error("Primary Runtime artifact resume response size does not match GitHub metadata.");
    }
    await assertResponseLength(
      response,
      expectedSize === undefined ? undefined : expectedSize - partialSize,
    );
    await writeResponseBody(response, zipPath, { flags: "a" });
  } else if (response.status === 200) {
    await assertResponseLength(response, expectedSize);
    await writeResponseBody(response, zipPath, { flags: "w" });
  } else {
    throw new Error(`Primary Runtime artifact download failed with HTTP ${response.status}.`);
  }

  const completeSize = await fileSize(zipPath);
  if (expectedSize !== undefined && completeSize !== expectedSize) {
    throw new Error("Primary Runtime artifact ZIP is incomplete after download.");
  }
  if (expectedSha256 && (await sha256File(zipPath)) !== expectedSha256) {
    await rm(zipPath, { force: true });
    throw new Error("Primary Runtime artifact ZIP does not match the GitHub artifact digest.");
  }
  return zipPath;
}

async function resolveArtifactDownloadUrl({
  githubRepository,
  artifactId,
  authToken,
  fetchImpl,
  apiBaseUrl,
}) {
  const initialEndpoint = new URL(
    `/repos/${githubRepository}/actions/artifacts/${artifactId}/zip`,
    apiBaseUrl,
  );
  let endpoint = initialEndpoint;
  for (let redirects = 0; redirects <= maxGitHubApiArtifactRedirects; redirects += 1) {
    const response = await fetchImpl(endpoint, {
      headers: githubArtifactApiHeaders(authToken),
      redirect: "manual",
    });
    if (response.status === 302) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error("GitHub artifact download URL response did not include a Location header.");
      }
      return validateSignedArtifactDownloadUrl(location, endpoint);
    }
    if (response.status === 301 || response.status === 308) {
      const location = response.headers.get("location");
      if (!location) {
        throw new Error("GitHub artifact API redirect did not include a Location header.");
      }
      endpoint = validateGitHubArtifactApiRedirect(location, endpoint, initialEndpoint);
      continue;
    }
    throw new Error(`GitHub artifact download URL request failed with HTTP ${response.status}.`);
  }
  throw new Error("GitHub artifact API redirect limit was exceeded.");
}

function githubArtifactApiHeaders(authToken) {
  return {
    Accept: "application/vnd.github+json",
    Authorization: `Bearer ${authToken}`,
    "User-Agent": "daswork-primary-runtime-feed-development-import",
    "X-GitHub-Api-Version": "2022-11-28",
  };
}

function validateGitHubArtifactApiRedirect(location, currentEndpoint, initialEndpoint) {
  const redirected = new URL(location, currentEndpoint);
  if (redirected.origin !== currentEndpoint.origin) {
    throw new Error("GitHub artifact API redirect changed origin.");
  }
  if (!isGitHubArtifactApiEndpoint(redirected, initialEndpoint)) {
    throw new Error("GitHub artifact API redirect is not trusted.");
  }
  return redirected;
}

function isGitHubArtifactApiEndpoint(endpoint, initialEndpoint) {
  if (initialEndpoint.protocol === "https:" && initialEndpoint.hostname === "api.github.com") {
    return endpoint.protocol === "https:" && endpoint.hostname === "api.github.com";
  }
  return isLoopbackHttpTestApi(initialEndpoint) && isLoopbackHttpTestApi(endpoint);
}

function validateSignedArtifactDownloadUrl(location, apiEndpoint) {
  const url = new URL(location, apiEndpoint);
  if (url.protocol === "https:") return url.toString();
  if (url.protocol === "http:" && isLoopbackHttpTestApi(apiEndpoint)) {
    return url.toString();
  }
  throw new Error("GitHub artifact download URL must use HTTPS.");
}

function isLoopbackHttpTestApi(apiEndpoint) {
  return (
    apiEndpoint.protocol === "http:" &&
    (apiEndpoint.hostname === "127.0.0.1" ||
      apiEndpoint.hostname === "::1" ||
      apiEndpoint.hostname === "localhost")
  );
}

function readArtifactSize(artifact) {
  return Number.isSafeInteger(artifact?.size_in_bytes) && artifact.size_in_bytes > 0
    ? artifact.size_in_bytes
    : undefined;
}

function readArtifactSha256Digest(artifact) {
  if (typeof artifact?.digest !== "string" || artifact.digest.length === 0) {
    return undefined;
  }
  const match = artifact.digest.match(/^sha256:([a-f0-9]{64})$/iu);
  if (!match) {
    throw new Error("Primary Runtime artifact metadata has an unsupported digest format.");
  }
  return match[1].toLowerCase();
}

async function verifyCompleteArtifactZip(zipPath, artifact) {
  const expectedSize = readArtifactSize(artifact);
  const actualSize = await fileSize(zipPath);
  if (expectedSize !== undefined && actualSize !== expectedSize) {
    throw new Error("Primary Runtime artifact ZIP size does not match GitHub metadata.");
  }
  const expectedSha256 = readArtifactSha256Digest(artifact);
  if (expectedSha256 && (await sha256File(zipPath)) !== expectedSha256) {
    await rm(zipPath, { force: true });
    throw new Error("Primary Runtime artifact ZIP does not match the GitHub artifact digest.");
  }
}

function parseContentRange(value) {
  const match = value?.match(/^bytes (\d+)-(\d+)\/(\d+)$/u);
  if (!match) return undefined;
  const start = Number(match[1]);
  const end = Number(match[2]);
  const size = Number(match[3]);
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    !Number.isSafeInteger(size) ||
    start < 0 ||
    end < start ||
    size <= end
  ) {
    return undefined;
  }
  return { start, end, size };
}

async function assertResponseLength(response, expectedLength) {
  if (expectedLength === undefined) return;
  const value = response.headers.get("content-length");
  if (value === null) return;
  const actualLength = Number(value);
  if (!Number.isSafeInteger(actualLength) || actualLength !== expectedLength) {
    throw new Error("Primary Runtime artifact response length does not match GitHub metadata.");
  }
}

async function writeResponseBody(response, path, { flags }) {
  if (!response.body) {
    throw new Error("Primary Runtime artifact download response did not include a body.");
  }
  await pipeline(
    Readable.fromWeb(response.body),
    createWriteStream(path, { flags, mode: 0o600 }),
  );
}

export async function extractSafeArtifactZip(zipPath, outputRoot, files) {
  const root = resolve(outputRoot);
  await mkdir(root, { recursive: true });
  const entries = await readSafeZipEntries(zipPath);
  if (files && files.some((file) => !entries.some((entry) => entry.name === file && !entry.directory))) {
    throw new Error("Primary Runtime artifact is missing required files.");
  }
  for (const entry of entries) {
    if (files && !files.includes(entry.name)) continue;
    const outputPath = resolve(root, entry.name);
    if (!isInside(root, outputPath)) {
      throw new Error("Primary Runtime artifact ZIP entry escapes the extraction root.");
    }
    if (entry.directory) {
      await mkdir(outputPath, { recursive: true });
      continue;
    }
    await mkdir(resolve(outputPath, ".."), { recursive: true });
    if (entry.compressedSize === 0) {
      await writeFile(outputPath, "", { mode: 0o600 });
      continue;
    }
    const source = createReadStream(zipPath, {
      start: entry.dataOffset,
      end: entry.dataOffset + entry.compressedSize - 1,
    });
    const destination = createWriteStream(outputPath, {
      flags: "w",
      mode: 0o600,
    });
    if (entry.method === 0) {
      await pipeline(source, destination);
    } else if (entry.method === 8) {
      await pipeline(source, createInflateRaw(), destination);
    } else {
      throw new Error("Primary Runtime artifact ZIP entry uses an unsupported compression method.");
    }
  }
}

async function readSafeZipEntries(zipPath) {
  const zip = await open(zipPath, "r");
  try {
    const { size } = await zip.stat();
    const eocd = await readZipEndOfCentralDirectory(zip, size);
    if (eocd.centralDirectorySize > maxZipCentralDirectoryBytes) {
      throw new Error("Primary Runtime artifact ZIP central directory is too large.");
    }
    if (eocd.centralDirectoryOffset + eocd.centralDirectorySize > size) {
      throw new Error("Primary Runtime artifact ZIP central directory escapes the archive.");
    }
    const centralDirectory = Buffer.alloc(eocd.centralDirectorySize);
    await zip.read(
      centralDirectory,
      0,
      centralDirectory.length,
      eocd.centralDirectoryOffset,
    );
    const entries = [];
    const seen = new Set();
    let offset = 0;
    for (let index = 0; index < eocd.entryCount; index += 1) {
      if (centralDirectory.readUInt32LE(offset) !== 0x02014b50) {
        throw new Error("Primary Runtime artifact ZIP has an invalid central directory.");
      }
      const flags = centralDirectory.readUInt16LE(offset + 8);
      const method = centralDirectory.readUInt16LE(offset + 10);
      const compressedSize = centralDirectory.readUInt32LE(offset + 20);
      const uncompressedSize = centralDirectory.readUInt32LE(offset + 24);
      const nameLength = centralDirectory.readUInt16LE(offset + 28);
      const extraLength = centralDirectory.readUInt16LE(offset + 30);
      const commentLength = centralDirectory.readUInt16LE(offset + 32);
      const externalAttributes = centralDirectory.readUInt32LE(offset + 38);
      const localHeaderOffset = centralDirectory.readUInt32LE(offset + 42);
      const nextOffset = offset + 46 + nameLength + extraLength + commentLength;
      if (nextOffset > centralDirectory.length) {
        throw new Error("Primary Runtime artifact ZIP has a truncated central directory.");
      }
      const name = centralDirectory
        .subarray(offset + 46, offset + 46 + nameLength)
        .toString("utf8");
      const directory = name.endsWith("/");
      assertSafeZipEntry({
        name,
        flags,
        method,
        compressedSize,
        uncompressedSize,
        externalAttributes,
        localHeaderOffset,
      });
      if (seen.has(name)) {
        throw new Error("Primary Runtime artifact ZIP contains duplicate entries.");
      }
      seen.add(name);
      const dataOffset = await readZipEntryDataOffset(zip, localHeaderOffset, size);
      if (dataOffset + compressedSize > size) {
        throw new Error("Primary Runtime artifact ZIP entry data escapes the archive.");
      }
      entries.push({
        name,
        method,
        compressedSize,
        directory,
        dataOffset,
      });
      offset = nextOffset;
    }
    if (offset !== centralDirectory.length) {
      throw new Error("Primary Runtime artifact ZIP has unexpected central directory data.");
    }
    return entries;
  } finally {
    await zip.close();
  }
}

async function readZipEndOfCentralDirectory(zip, size) {
  const tailLength = Math.min(size, 65_557);
  const tail = Buffer.alloc(tailLength);
  await zip.read(tail, 0, tail.length, size - tailLength);
  for (let offset = tail.length - 22; offset >= 0; offset -= 1) {
    if (tail.readUInt32LE(offset) !== 0x06054b50) continue;
    const diskNumber = tail.readUInt16LE(offset + 4);
    const centralDirectoryDisk = tail.readUInt16LE(offset + 6);
    const diskEntryCount = tail.readUInt16LE(offset + 8);
    const entryCount = tail.readUInt16LE(offset + 10);
    const centralDirectorySize = tail.readUInt32LE(offset + 12);
    const centralDirectoryOffset = tail.readUInt32LE(offset + 16);
    const commentLength = tail.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength !== tail.length) continue;
    if (diskNumber !== 0 || centralDirectoryDisk !== 0 || diskEntryCount !== entryCount) {
      throw new Error("Primary Runtime artifact ZIP cannot span multiple disks.");
    }
    if (
      entryCount === 0xffff ||
      centralDirectorySize === 0xffffffff ||
      centralDirectoryOffset === 0xffffffff
    ) {
      throw new Error("Primary Runtime artifact ZIP64 archives are not supported.");
    }
    return { entryCount, centralDirectorySize, centralDirectoryOffset };
  }
  throw new Error("Primary Runtime artifact ZIP is missing its central directory.");
}

function assertSafeZipEntry({
  name,
  flags,
  method,
  compressedSize,
  uncompressedSize,
  externalAttributes,
  localHeaderOffset,
}) {
  const normalizedName = name.endsWith("/") ? name.slice(0, -1) : name;
  if (
    !normalizedName ||
    name.includes("\\") ||
    name.startsWith("/") ||
    /^[A-Za-z]:/u.test(name)
  ) {
    throw new Error("Primary Runtime artifact ZIP contains an unsafe entry path.");
  }
  const parts = normalizedName.split("/");
  if (parts.some((part) => part === "" || part === "." || part === "..")) {
    throw new Error("Primary Runtime artifact ZIP contains an unsafe entry path.");
  }
  if ((flags & 0x1) !== 0) {
    throw new Error("Primary Runtime artifact ZIP contains an encrypted entry.");
  }
  if (method !== 0 && method !== 8) {
    throw new Error("Primary Runtime artifact ZIP entry uses an unsupported compression method.");
  }
  if (
    compressedSize === 0xffffffff ||
    uncompressedSize === 0xffffffff ||
    localHeaderOffset === 0xffffffff
  ) {
    throw new Error("Primary Runtime artifact ZIP64 entries are not supported.");
  }
  const unixMode = externalAttributes >>> 16;
  if ((unixMode & 0o170000) === 0o120000) {
    throw new Error("Primary Runtime artifact ZIP contains a symlink entry.");
  }
}

async function readZipEntryDataOffset(zip, localHeaderOffset, archiveSize) {
  const header = Buffer.alloc(30);
  await zip.read(header, 0, header.length, localHeaderOffset);
  if (header.readUInt32LE(0) !== 0x04034b50) {
    throw new Error("Primary Runtime artifact ZIP entry has an invalid local header.");
  }
  const nameLength = header.readUInt16LE(26);
  const extraLength = header.readUInt16LE(28);
  const dataOffset = localHeaderOffset + 30 + nameLength + extraLength;
  if (dataOffset > archiveSize) {
    throw new Error("Primary Runtime artifact ZIP entry data escapes the archive.");
  }
  return dataOffset;
}

async function fileSize(path) {
  try {
    const details = await lstat(path);
    if (!details.isFile()) return undefined;
    return details.size;
  } catch (error) {
    if (error?.code === "ENOENT") return undefined;
    throw error;
  }
}

function isInside(root, candidate) {
  const diff = relative(resolve(root), resolve(candidate));
  return (
    diff !== "" &&
    !diff.startsWith("..") &&
    !isAbsolute(diff) &&
    !diff.split(sep).includes("..")
  );
}

function delay(milliseconds) {
  return new Promise((resolveDelay) => setTimeout(resolveDelay, milliseconds));
}
