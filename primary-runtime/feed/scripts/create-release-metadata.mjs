import { link, readFile } from "node:fs/promises";
import { join } from "node:path";

import {
  makeRuntimeRelease,
  normalizeFeedOrigin,
  parseFeedPublicKeyring,
  publishRuntimeFeed,
} from "../src/repository.mjs";

const [repositoryRoot, targetRoot, keyRoot, baseUrl, ...extra] = process.argv.slice(2);
if (!repositoryRoot || !targetRoot || !keyRoot || !baseUrl || extra.length) {
  throw new Error("Expected <feed-root> <linux-target-root> <engineering-key-root> <loopback-origin>.");
}
const origin = normalizeFeedOrigin(baseUrl);
if (new URL(origin).hostname !== "127.0.0.1") {
  throw new Error("The engineering R07 fixture uses loopback HTTPS.");
}
const provenance = JSON.parse(await readFile(join(targetRoot, "provenance.json")));
const budgets = JSON.parse(await readFile(join(targetRoot, "runtime-budgets.json")));
if (provenance.target !== "linux-x64" || provenance.releaseClass !== "engineering-final-candidate") {
  throw new Error("R07 requires the same-run Linux final candidate.");
}
const signing = {
  keyId: "engineering-manifest-v1",
  privateKey: await readFile(join(keyRoot, "private-key.pem"), "utf8"),
  publicKeys: parseFeedPublicKeyring(await readFile(join(keyRoot, "public-keyring.json"), "utf8"), "R07"),
};
const release = makeRuntimeRelease({
  target: provenance.target,
  version: provenance.bundleVersion,
  sizeBytes: provenance.archiveSizeBytes,
  sha256: provenance.archiveSha256,
  budget: budgets.targets["linux-x64"],
  origin,
});
await publishRuntimeFeed({
  repositoryRoot,
  channel: "engineering",
  allowSingleTarget: true,
  signing,
  selectBatch: async () => ({
    releases: [release],
    loadArchive: (_release, scratch) => link(join(targetRoot, "primary-runtime.zip"), join(scratch, "primary-runtime.zip")),
  }),
});
