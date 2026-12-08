import { open, readFile } from "node:fs/promises";
import { createServer } from "node:https";
import { resolve } from "node:path";
import { pipeline } from "node:stream/promises";

import { runtimeFeedPathForRequest } from "./repository.mjs";

export async function createPrimaryRuntimeFeedServer({ repositoryRoot, tls, allowedHosts }) {
  if (!repositoryRoot || !tls?.keyPath || !tls?.certPath) {
    throw new Error("Primary Runtime feed requires a repository root and TLS key/certificate paths.");
  }
  const trustedHosts = normalizeAllowedRequestHosts(allowedHosts);
  const [key, cert] = await Promise.all([readFile(tls.keyPath), readFile(tls.certPath)]);
  return createServer({ key, cert }, async (request, response) => {
    let handle;
    try {
      if (!isAllowedRequestHost(request.headers.host, trustedHosts)) {
        sendError(response, 421);
        return;
      }
      if (request.method !== "GET" && request.method !== "HEAD") {
        response.setHeader("allow", "GET, HEAD");
        sendError(response, 405);
        return;
      }
      const pathname = new URL(request.url ?? "/", "https://primary-runtime.invalid").pathname;
      const relativePath = runtimeFeedPathForRequest(pathname);
      if (!relativePath) {
        sendError(response, 404);
        return;
      }
      handle = await open(resolve(repositoryRoot, relativePath), "r").catch((error) => {
        if (error.code === "ENOENT" || error.code === "ENOTDIR") return undefined;
        throw error;
      });
      const asset = await handle?.stat();
      if (!asset?.isFile()) {
        sendError(response, 404);
        return;
      }

      // Open once so an atomic manifest replacement cannot mix headers and body.
      const archive = relativePath.startsWith("archives/");
      const headers = {
        "content-type": archive ? "application/zip" : "application/json",
        "content-length": String(asset.size),
        "cache-control": archive ? "public, max-age=31536000, immutable" : "no-store",
        "x-content-type-options": "nosniff",
      };
      if (archive) {
        headers.etag = '"' + asset.size.toString(16) + "-" + asset.mtimeMs.toString(16) + '"';
        if (request.headers["if-none-match"]?.split(/,\s*/u).includes(headers.etag)) {
          response.writeHead(304, { etag: headers.etag, "cache-control": headers["cache-control"] });
          response.end();
          return;
        }
      }
      response.writeHead(200, headers);
      if (request.method === "HEAD") response.end();
      else await pipeline(handle.createReadStream({ autoClose: false }), response);
    } catch {
      if (response.headersSent) response.destroy();
      else if (!response.destroyed) sendError(response, 500);
    } finally {
      await handle?.close();
    }
  });
}

function sendError(response, status) {
  response.writeHead(status, { "cache-control": "no-store" });
  response.end(status === 500 ? "Runtime feed error" : undefined);
}

export function normalizeAllowedRequestHosts(hosts) {
  if (!Array.isArray(hosts) || hosts.length === 0) {
    throw new Error("Primary Runtime feed allowed request hosts are required.");
  }
  return [...new Set(hosts.map(normalizeRequestHost))];
}

export function isAllowedRequestHost(host, allowedHosts) {
  if (typeof host !== "string") return false;
  try {
    return allowedHosts.includes(normalizeRequestHost(host));
  } catch {
    return false;
  }
}

async function main() {
  const repositoryRoot = process.env.PRIMARY_RUNTIME_FEED_ROOT;
  const keyPath = process.env.PRIMARY_RUNTIME_FEED_TLS_KEY;
  const certPath = process.env.PRIMARY_RUNTIME_FEED_TLS_CERT;
  const allowedHosts = process.env.PRIMARY_RUNTIME_FEED_ALLOWED_HOSTS?.split(
    ",",
  )
    .map((host) => host.trim())
    .filter(Boolean);
  const port = Number(process.env.PRIMARY_RUNTIME_FEED_PORT ?? "9443");
  const host = process.env.PRIMARY_RUNTIME_FEED_HOST ?? "127.0.0.1";
  if (!Number.isInteger(port) || port <= 0 || port > 65535)
    throw new Error("Invalid feed port.");
  const server = await createPrimaryRuntimeFeedServer({
    repositoryRoot,
    tls: { keyPath, certPath },
    allowedHosts,
  });
  server.listen(port, host, () => {
    console.info(`Primary Runtime feed listening on https://${host}:${port}`);
  });
}

function normalizeRequestHost(value) {
  if (!value || value !== value.trim() || /[/?#@]/u.test(value)) {
    throw new Error("Primary Runtime feed request host is invalid.");
  }
  let url;
  try {
    url = new URL(`https://${value}`);
  } catch {
    throw new Error("Primary Runtime feed request host is invalid.");
  }
  if (
    url.username ||
    url.password ||
    url.pathname !== "/" ||
    url.search ||
    url.hash ||
    !url.hostname
  ) {
    throw new Error("Primary Runtime feed request host is invalid.");
  }
  return url.host;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
