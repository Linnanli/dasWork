import { readFile } from 'node:fs/promises';
import { createServer, request } from 'node:https';
import { join } from 'node:path';

type Observation = {
  authorizationPresent: boolean;
  bearerPresent: boolean;
  status: number;
  failureClasses: string[];
  callId: string | null;
  clientDisconnected?: boolean;
};

export async function startNativeBudgetIngress(target: URL, tlsRoot: string, captureAuthorization = false) {
  if (target.protocol !== 'https:' || target.hostname !== '127.0.0.1' || !target.port)
    throw new Error('Budget observation requires the owned loopback gateway');
  const [ca, cert, key] = await Promise.all(['ca.crt', 'server.crt', 'server.key']
    .map(name => readFile(join(tlsRoot, name))));
  const observations: Observation[] = [];
  const retainedObservations = new Map<string, Observation>();
  let desktopAuthorization: string | undefined;
  let differentAuthorizations = false;
  let armedGate: string | undefined;
  const server = createServer({ cert, key }, (incoming, outgoing) => {
    const isResponseRequest = incoming.method === 'POST' && /^\/(v1\/)?responses(?:\?|$)/.test(incoming.url ?? '');
    const retainedGate = isResponseRequest ? armedGate : undefined;
    if (retainedGate) armedGate = undefined;
    const upstream = request({ hostname: target.hostname, port: target.port, ca,
      path: incoming.url, method: incoming.method,
      headers: { ...incoming.headers, host: target.host, connection: 'close' }, agent: false,
      signal: retainedGate ? AbortSignal.timeout(100_000) : undefined
    }, response => {
      const status = response.statusCode!;
      if (isResponseRequest) {
        const authorization = incoming.headers.authorization ?? '';
        const id = response.headers['x-litellm-call-id'];
        const observation: Observation = {
          authorizationPresent: Boolean(authorization), bearerPresent: /^Bearer \S+$/i.test(authorization),
          status, failureClasses: [], callId: typeof id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(id) ? id : null
        };
        const record = () => {
          observations.push(observation);
          if (retainedGate) retainedObservations.set(retainedGate, observation);
        };
        if (captureAuthorization && observation.bearerPresent) {
          if (desktopAuthorization && desktopAuthorization !== authorization) differentAuthorizations = true;
          desktopAuthorization = authorization;
        }
        if (outgoing.destroyed) observation.clientDisconnected = !outgoing.writableFinished;
        else outgoing.once('close', () => { observation.clientDisconnected = !outgoing.writableFinished; });
        if (status < 400) {
          // The client may close a successful SSE connection after the terminal event.
          record();
        } else {
          let body = '';
          response.on('data', chunk => { body = (body + String(chunk)).slice(0, 8192); });
          response.once('end', () => {
            try {
              const error = JSON.parse(body).error;
              const category: unknown = error?.type;
              if (category === 'budget_exceeded') observation.failureClasses.push('NATIVE_BUDGET_EXCEEDED');
              if (category === 'budget_enforcement_unavailable')
                observation.failureClasses.push('NATIVE_BUDGET_BACKEND_UNAVAILABLE');
            } catch { /* A malformed error stays visible as a missing failure class. */ }
            record();
          });
        }
      }
      response.once('error', () => outgoing.destroy());
      if (outgoing.destroyed) response.resume();
      else {
        outgoing.writeHead(status, response.headers);
        response.pipe(outgoing);
      }
    });
    upstream.once('error', () => outgoing.destroy());
    if (!retainedGate) outgoing.once('close', () => upstream.destroy());
    incoming.pipe(upstream);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Budget observation ingress is unavailable');
  const probeResponses = (model: string, input: string, maxOutputTokens: number) =>
    new Promise<{ status: number; errorType: string | null }>((resolve, reject) => {
      if (!desktopAuthorization || differentAuthorizations || !/^dw-model-[1-9][0-9]*$/.test(model))
        throw new Error('Responses probe requires one original Desktop authorization and one owned model');
      const probe = request({ hostname: target.hostname, port: target.port, ca, path: '/v1/responses', method: 'POST',
        headers: { Authorization: desktopAuthorization, 'Content-Type': 'application/json', connection: 'close' },
        agent: false,
        signal: AbortSignal.timeout(5_000)
      }, response => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', chunk => { body = (body + String(chunk)).slice(0, 8192); });
        response.once('error', reject);
        response.once('end', () => {
          try {
            const bodyType = response.headers['content-type'];
            const payload = bodyType?.startsWith('application/json') ? JSON.parse(body) : null;
            resolve({ status: response.statusCode!, errorType: payload?.error?.type ?? null });
          } catch (error) {
            reject(error);
          }
        });
      });
      probe.once('error', reject);
      probe.end(JSON.stringify({ model, input, max_output_tokens: maxOutputTokens }));
    });
  return {
    url: `https://127.0.0.1:${address.port}/v1`,
    observations: () => observations.slice(),
    retainNextResponseAcrossDisconnect: (gate: string) => {
      if (armedGate) throw new Error('A Native inference gate is already armed');
      armedGate = gate;
    },
    retainedObservation: (gate: string) => retainedObservations.get(gate),
    probeResponses,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    })
  };
}
