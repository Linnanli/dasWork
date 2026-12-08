import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, relative, sep } from "node:path";

import { parseFeedPublicKeyring } from "../src/repository.mjs";
import { publishFinalRuntimeFeed } from "./final-release.mjs";
import { githubRepositoryForCurrentCheckout } from "./github-artifacts.mjs";

try {
  const [flag, id, ...rest] = process.argv.slice(2);
  if (flag !== "--source-run-id" || !/^[1-9]\d*$/u.test(id ?? "") || rest.length) {
    throw new Error("Expected --source-run-id <id>.");
  }
  const repositoryRoot = await realpath(required("DASWORK_RUNTIME_FEED_ROOT"));
  const keyPath = await realpath(required("DASWORK_RUNTIME_FEED_SIGNING_KEY_PATH"));
  const keyLocation = relative(repositoryRoot, keyPath);
  if (!isAbsolute(keyLocation) && keyLocation !== ".." && !keyLocation.startsWith(".." + sep)) {
    throw new Error("Keep the Runtime signing private key outside the Nginx mount.");
  }
  const keyFile = await stat(keyPath);
  if (!keyFile.isFile() || (keyFile.mode & 0o077) !== 0) {
    throw new Error("Runtime signing key must be a private file (0600 or 0400).");
  }
  const privateKey = createPrivateKey(await readFile(keyPath));
  if (privateKey.asymmetricKeyType !== "ed25519") throw new Error("Expected an Ed25519 signing key.");
  const keyId = required("DASWORK_RUNTIME_FEED_KEY_ID");
  const keyringPath = process.env.DASWORK_RUNTIME_FEED_PUBLIC_KEYS_PATH;
  const publicKeys = keyringPath ? parseFeedPublicKeyring(await readFile(keyringPath, "utf8"), "release") : {};
  const signingPublicKey = createPublicKey(privateKey).export({ type: "spki", format: "pem" });
  if (Object.hasOwn(publicKeys, keyId) &&
      createPublicKey(publicKeys[keyId]).export({ type: "spki", format: "pem" }) !== signingPublicKey) {
    throw new Error("The Runtime signing key does not match the configured public keyring.");
  }

  const result = await publishFinalRuntimeFeed({
    repositoryRoot,
    githubRepository: process.env.DASWORK_RUNTIME_FEED_GITHUB_REPOSITORY || await githubRepositoryForCurrentCheckout(),
    sourceRunId: Number(id),
    origin: required("DASWORK_RUNTIME_FEED_ORIGIN"),
    signing: { keyId, privateKey, publicKeys: { ...publicKeys, [keyId]: signingPublicKey } },
  });
  console.info(JSON.stringify({
    sourceRunId: Number(id),
    sequence: result.manifest.sequence,
    manifestSha256: result.manifestSha256,
    changed: result.changed,
  }));
} catch (error) {
  console.error("Primary Runtime publication failed: " + error.message);
  process.exitCode = 1;
}

function required(name) {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(name + " is required.");
  return value;
}
