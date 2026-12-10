import { once } from "node:events";
import { generateKeyPairSync, X509Certificate } from "node:crypto";
import { access, lstat, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, resolve } from "node:path";

import { jsonBytes, parseFeedPublicKeyring, writeFileAtomic } from "../src/repository.mjs";
import { createPrimaryRuntimeFeedServer } from "../src/server.mjs";
import { publishFinalRuntimeFeed } from "./final-release.mjs";
import { githubRepositoryForCurrentCheckout, runCommand } from "./github-artifacts.mjs";

const packageRoot = resolve(import.meta.dirname, "..");
const developmentChannel = "development";
const loopbackHost = "127.0.0.1";
const defaultPort = 9443;

export function defaultDevelopmentProfileRoot() {
  return resolve(packageRoot, "var", "development");
}

export function parseDevelopmentCliOptions(argv, env = process.env) {
  const options = {
    profileRoot:
      env.PRIMARY_RUNTIME_FEED_DEVELOPMENT_ROOT?.trim() ||
      defaultDevelopmentProfileRoot(),
    sourceRunId: env.DASWORK_PRIMARY_RUNTIME_DEV_SOURCE_RUN?.trim(),
    port: env.DASWORK_PRIMARY_RUNTIME_DEV_FEED_PORT?.trim(),
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) {
      throw new Error("Expected a value for --profile-root, --source-run, or --port.");
    }
    index += 1;
    if (flag === "--profile-root") options.profileRoot = value;
    else if (flag === "--source-run") options.sourceRunId = value;
    else if (flag === "--port") options.port = value;
    else throw new Error("Expected --profile-root, --source-run, or --port.");
  }

  if (!isAbsolute(options.profileRoot)) {
    throw new Error("Primary Runtime feed development profile root must be absolute.");
  }
  const port = Number(options.port ?? defaultPort);
  if (!Number.isSafeInteger(port) || port <= 0 || port > 65_535) {
    throw new Error("Primary Runtime feed development port is invalid.");
  }
  if (options.sourceRunId && !/^\d+$/u.test(options.sourceRunId)) {
    throw new Error("Primary Runtime source run must be a positive GitHub Actions run ID.");
  }
  const sourceRunId = options.sourceRunId ? Number(options.sourceRunId) : undefined;
  if (sourceRunId !== undefined && (!Number.isSafeInteger(sourceRunId) || sourceRunId <= 0)) {
    throw new Error("Primary Runtime source run must be a positive GitHub Actions run ID.");
  }
  return Object.freeze({
    profileRoot: resolve(options.profileRoot),
    sourceRunId,
    port,
  });
}

export function profilePaths(profileRoot) {
  const root = resolve(profileRoot);
  return Object.freeze({
    root,
    repositoryRoot: join(root, "repository"),
    lockPath: join(root, ".lock"),
    profileStatePath: join(root, "profile.json"),
    clientProfilePath: join(root, "client-profile.json"),
    signingRoot: join(root, "signing-key"),
    manifestSigningPrivateKeyPath: join(root, "signing-key", "manifest-private-key.pem"),
    manifestPublicKeyringPath: join(root, "signing-key", "manifest-public-keyring.json"),
    legacySequencePath: join(root, "metadata-sequence.json"),
    tlsRoot: join(root, "tls"),
    tlsCaKeyPath: join(root, "tls", "ca-key.pem"),
    tlsCaPath: join(root, "tls", "ca-cert.pem"),
    tlsKeyPath: join(root, "tls", "server-key.pem"),
    tlsCertPath: join(root, "tls", "server-cert.pem"),
  });
}

export async function importDevelopmentRuntimeFeed(options) {
  const paths = profilePaths(options.profileRoot);
  const origin = "https://" + loopbackHost + ":" + options.port;
  const signing = await withProfileLock(paths.root, async () => {
    await ensureDevelopmentProfile(paths, options.port);
    const identity = await readDevelopmentSigning(paths);
    await assertTlsCertificateFresh(paths.tlsCertPath, "server certificate");
    await assertTlsCertificateFresh(paths.tlsCaPath, "CA certificate");
    return identity;
  });
  const result = await publishFinalRuntimeFeed({
    repositoryRoot: paths.repositoryRoot,
    githubRepository: await githubRepositoryForCurrentCheckout(),
    sourceRunId: options.sourceRunId,
    expectedCommit: await runCommand("git", ["rev-parse", "HEAD"]),
    origin,
    signing,
    channel: developmentChannel,
    sequenceFloor: await readLegacySequence(paths),
  });
  await writeFileAtomic(paths.clientProfilePath, jsonBytes({
    origin,
    channel: developmentChannel,
    caPath: paths.tlsCaPath,
    manifestPublicKeys: signing.publicKeys,
  }), 0o600);
  return { ...result, clientProfilePath: paths.clientProfilePath };
}

export async function serveDevelopmentRuntimeFeed(options) {
  const paths = profilePaths(options.profileRoot);
  const profile = await readClientProfile(paths.clientProfilePath);
  if (profile.origin !== `https://${loopbackHost}:${options.port}`) {
    throw new Error("Primary Runtime feed client profile does not match the requested serve origin.");
  }
  await assertTlsCertificateFresh(paths.tlsCertPath, "service certificate");
  await assertTlsCertificateFresh(paths.tlsCaPath, "CA certificate");
  const server = await createPrimaryRuntimeFeedServer({
    repositoryRoot: paths.repositoryRoot,
    tls: { keyPath: paths.tlsKeyPath, certPath: paths.tlsCertPath },
    allowedHosts: [`${loopbackHost}:${options.port}`],
  });
  await new Promise((resolveServer, reject) => {
    server.once("error", reject);
    server.listen(options.port, loopbackHost, () => {
      server.off("error", reject);
      resolveServer(undefined);
    });
  });
  console.info(`Primary Runtime development feed listening on https://${loopbackHost}:${options.port}`);
  await once(server, "close");
}

export async function assertTlsCertificateFresh(path, label, now = new Date()) {
  const certificate = new X509Certificate(await readFile(path));
  if (Date.parse(certificate.validTo) <= now.getTime()) {
    throw new Error(`Primary Runtime development TLS ${label} has expired.`);
  }
}

export async function readClientProfile(path) {
  const profile = await readJson(path);
  const origin = new URL(profile.origin);
  const keys = Object.keys(profile).sort();
  if (
    keys.length !== 4 ||
    keys.join(",") !== "caPath,channel,manifestPublicKeys,origin" ||
    origin.protocol !== "https:" ||
    origin.hostname !== loopbackHost ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash ||
    profile.channel !== developmentChannel ||
    !isAbsolute(profile.caPath) ||
    typeof profile.manifestPublicKeys !== "object"
  ) {
    throw new Error("Primary Runtime feed client profile is invalid.");
  }
  await access(profile.caPath);
  return profile;
}

async function ensureDevelopmentProfile(paths, port) {
  const existed = await exists(paths.profileStatePath);
  await mkdir(paths.root, { recursive: true, mode: 0o700 });
  await mkdir(paths.repositoryRoot, { recursive: true });
  if (!existed) {
    await writeJson(paths.profileStatePath, {
      schemaVersion: 1,
      origin: `https://${loopbackHost}:${port}`,
      channel: developmentChannel,
    });
  }
  await ensureDevelopmentSigning(paths, { allowCreate: !existed });
  await ensureDevelopmentTls(paths, { allowCreate: !existed });
}

async function ensureDevelopmentSigning(paths, { allowCreate }) {
  if (await exists(paths.manifestSigningPrivateKeyPath)) return;
  if (!allowCreate) {
    throw new Error("Primary Runtime development manifest key is missing from an existing profile.");
  }
  await mkdir(paths.signingRoot, { recursive: true, mode: 0o700 });
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
  await writeFile(
    paths.manifestSigningPrivateKeyPath,
    privateKey.export({ type: "pkcs8", format: "pem" }),
    { mode: 0o600 },
  );
  await writeJson(paths.manifestPublicKeyringPath, { "engineering-manifest-v1": publicKeyPem }, { mode: 0o644 });
}

async function readDevelopmentSigning(paths) {
  const [key, keyring] = await Promise.all([
    lstat(paths.manifestSigningPrivateKeyPath),
    readFile(paths.manifestPublicKeyringPath, "utf8"),
  ]);
  if (!key.isFile()) {
    throw new Error("Primary Runtime development signing private key is not a file.");
  }
  return Object.freeze({
    keyId: "engineering-manifest-v1",
    privateKey: await readFile(paths.manifestSigningPrivateKeyPath, "utf8"),
    publicKeys: parseFeedPublicKeyring(keyring, "manifest"),
  });
}

async function ensureDevelopmentTls(paths, { allowCreate }) {
  if ((await exists(paths.tlsKeyPath)) && (await exists(paths.tlsCertPath)) && (await exists(paths.tlsCaPath))) {
    return;
  }
  if (!allowCreate) {
    throw new Error("Primary Runtime development TLS material is missing from an existing profile.");
  }
  await createLoopbackTls(paths);
}

async function createLoopbackTls(paths) {
  const requestPath = join(paths.tlsRoot, "server.csr");
  const extensionsPath = join(paths.tlsRoot, "server-extensions.cnf");
  await mkdir(paths.tlsRoot, { recursive: true, mode: 0o700 });
  await runCommand("openssl", [
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    paths.tlsCaKeyPath,
    "-out",
    paths.tlsCaPath,
    "-days",
    "1825",
    "-subj",
    "/CN=daswork-primary-runtime-development-ca",
    "-addext",
    "basicConstraints=critical,CA:TRUE",
    "-addext",
    "keyUsage=critical,keyCertSign,cRLSign",
  ]);
  await runCommand("openssl", [
    "req",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    paths.tlsKeyPath,
    "-out",
    requestPath,
    "-subj",
    "/CN=127.0.0.1",
  ]);
  await writeFile(
    extensionsPath,
    [
      "basicConstraints=critical,CA:FALSE",
      "keyUsage=critical,digitalSignature,keyEncipherment",
      "extendedKeyUsage=serverAuth",
      "subjectAltName=IP:127.0.0.1",
    ].join("\n") + "\n",
    { mode: 0o600 },
  );
  await runCommand("openssl", [
    "x509",
    "-req",
    "-in",
    requestPath,
    "-CA",
    paths.tlsCaPath,
    "-CAkey",
    paths.tlsCaKeyPath,
    "-CAcreateserial",
    "-out",
    paths.tlsCertPath,
    "-days",
    "365",
    "-extfile",
    extensionsPath,
  ]);
  await rm(requestPath, { force: true });
  await rm(join(paths.tlsRoot, "ca-cert.srl"), { force: true });
}

async function readLegacySequence(paths) {
  try {
    const state = await readJson(paths.legacySequencePath);
    if (
      state?.schemaVersion !== 1 ||
      !Number.isSafeInteger(state.sequence) ||
      state.sequence < 0
    ) {
      throw new Error("Primary Runtime development metadata sequence state is invalid.");
    }
    return state.sequence;
  } catch (error) {
    if (error?.code === "ENOENT") return 0;
    throw error;
  }
}

async function withProfileLock(profileRoot, operation) {
  const paths = profilePaths(profileRoot);
  await mkdir(paths.root, { recursive: true, mode: 0o700 });
  await mkdir(paths.lockPath).catch((error) => {
    if (error?.code === "EEXIST") {
      throw new Error("Primary Runtime development profile is locked by another operation.");
    }
    throw error;
  });
  try {
    return await operation();
  } finally {
    await rm(paths.lockPath, { recursive: true, force: true });
  }
}

async function readJson(path) {
  return JSON.parse(await readFile(path, "utf8"));
}

async function writeJson(path, value, options = {}) {
  await mkdir(resolve(path, ".."), { recursive: true });
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, {
    mode: options.mode ?? 0o600,
  });
}

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

export async function developmentCliMain(command, argv) {
  const options = parseDevelopmentCliOptions(argv);
  if (command === "import") {
    const result = await importDevelopmentRuntimeFeed(options);
    console.info("Primary Runtime development feed sequence " + result.manifest.sequence + ".");
    console.info("Client profile: " + result.clientProfilePath);
    return;
  }
  if (command === "serve") {
    await serveDevelopmentRuntimeFeed(options);
    return;
  }
  throw new Error("Expected import or serve.");
}
