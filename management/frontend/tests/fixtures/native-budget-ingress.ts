import { readFile } from 'node:fs/promises';
import { createServer, request } from 'node:https';
import { join } from 'node:path';

type Observation = {
  authorizationPresent: boolean;
  bearerPresent: boolean;
  status: number;
  failureClasses: string[];
  callId: string | null;
};

export async function startNativeBudgetIngress(target: URL, tlsRoot: string) {
  if (target.protocol !== 'https:' || target.hostname !== '127.0.0.1' || !target.port)
    throw new Error('Budget observation requires the owned loopback gateway');
  const [ca, cert, key] = await Promise.all(['ca.crt', 'server.crt', 'server.key']
    .map(name => readFile(join(tlsRoot, name))));
  const observations: Observation[] = [];
  const server = createServer({ cert, key }, (incoming, outgoing) => {
    const upstream = request({ hostname: target.hostname, port: target.port, ca,
      path: incoming.url, method: incoming.method,
      headers: { ...incoming.headers, host: target.host, connection: 'close' }, agent: false
    }, response => {
      const status = response.statusCode!;
      if (incoming.method === 'POST' && /^\/(v1\/)?responses(?:\?|$)/.test(incoming.url ?? '')) {
        const authorization = incoming.headers.authorization ?? '';
        const id = response.headers['x-litellm-call-id'];
        const observation: Observation = {
          authorizationPresent: Boolean(authorization), bearerPresent: /^Bearer \S+$/i.test(authorization),
          status, failureClasses: [], callId: typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null
        };
        if (status < 400) {
          // The client may close a successful SSE connection after the terminal event.
          observations.push(observation);
        } else {
          let body = '';
          response.on('data', chunk => { body = (body + String(chunk)).slice(0, 8192); });
          response.once('end', () => {
            try {
              const category: unknown = JSON.parse(body).error?.type;
              if (category === 'budget_exceeded') observation.failureClasses.push('NATIVE_BUDGET_EXCEEDED');
              if (category === 'budget_enforcement_unavailable')
                observation.failureClasses.push('NATIVE_BUDGET_BACKEND_UNAVAILABLE');
            } catch { /* A malformed error stays visible as a missing failure class. */ }
            observations.push(observation);
          });
        }
      }
      outgoing.writeHead(status, response.headers);
      response.once('error', () => outgoing.destroy());
      response.pipe(outgoing);
    });
    upstream.once('error', () => outgoing.destroy());
    outgoing.once('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Budget observation ingress is unavailable');
  return {
    url: `https://127.0.0.1:${address.port}/v1`,
    observations: () => observations.slice(),
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    })
  };
}
