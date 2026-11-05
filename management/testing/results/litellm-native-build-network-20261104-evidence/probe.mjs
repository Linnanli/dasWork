import dns from 'node:dns/promises';
import { createHash } from 'node:crypto';

const report = {tlsVerification: 'default-enabled', responseBodiesSaved: false,
  proxyChanged: false, dnsChanged: false, dns: [], checks: []};
if (process.env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('TLS verification must remain enabled');
const resolver = new dns.Resolver({timeout: 2500, tries: 1});
report.configuredDnsServers = resolver.getServers();
for (const hostname of ['auth.docker.io', 'registry-1.docker.io', 'registry.npmjs.org']) {
  const item = {hostname};
  for (const [name, action] of [['systemLookup', () => dns.lookup(hostname, {all: true})],
    ['configuredResolverA', () => resolver.resolve4(hostname)]]) {
    try { item[name] = await action(); }
    catch (error) { item[name] = {errorCode: error.code ?? error.name}; }
  }
  report.dns.push(item);
}
let token;
async function read(label, url, options = {}, maxBytes = 16 * 1024 * 1024) {
  const started = Date.now();
  const item = {label};
  try {
    const response = await fetch(url, {...options, signal: AbortSignal.timeout(30000)});
    Object.assign(item, {httpStatus: response.status, bytes: 0,
      contentType: response.headers.get('content-type'),
      contentDigest: response.headers.get('docker-content-digest')});
    const chunks = [];
    const hash = createHash('sha256');
    for await (const chunk of response.body ?? []) {
      item.bytes += chunk.length;
      if (item.bytes > maxBytes) throw Object.assign(new Error(), {code: 'DIAGNOSTIC_BODY_LIMIT'});
      hash.update(chunk);
      if (maxBytes <= 1024 * 1024) chunks.push(chunk);
    }
    item.sha256 = hash.digest('hex');
    item.completeBodyRead = true;
    return {item, body: chunks.length ? Buffer.concat(chunks).toString('utf8') : null};
  } catch (error) {
    Object.assign(item, {errorName: error.name, errorCode: error.cause?.code ?? error.code ?? null,
      completeBodyRead: false});
    return {item, body: null};
  } finally {
    item.elapsedMs = Date.now() - started;
    report.checks.push(item);
  }
}
const auth = await read('dockerfile-anonymous-auth',
  'https://auth.docker.io/token?service=registry.docker.io&scope=repository:docker/dockerfile:pull', {}, 1024 * 1024);
if (auth.item.httpStatus === 200 && auth.body) {
  try { token = JSON.parse(auth.body).token; } catch {}
}
if (token) {
  const headers = {Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.oci.image.index.v1+json,application/vnd.docker.distribution.manifest.list.v2+json'};
  const result = await read('dockerfile-registry-manifest',
    'https://registry-1.docker.io/v2/docker/dockerfile/manifests/1', {headers}, 1024 * 1024);
  if (result.item.httpStatus === 200 && result.body) {
    try {
      const index = JSON.parse(result.body);
      result.item.platformManifestCount = Array.isArray(index.manifests) ? index.manifests.length : null;
    } catch {}
  }
}
await read('original-failing-lodash-tarball-complete',
  'https://registry.npmjs.org/lodash/-/lodash-4.18.1.tgz');
console.log(JSON.stringify(report));
