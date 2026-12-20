import { createHash, randomUUID } from 'node:crypto';
import { test, expect, password, type Deployment } from '../fixtures/enterprise.js';

function decodeChunked(raw: string) {
  const bytes = Buffer.from(raw);
  let offset = 0;
  const chunks = [];
  while (offset < bytes.length) {
    const end = bytes.indexOf('\r\n', offset);
    expect(end).toBeGreaterThanOrEqual(offset);
    const length = Number.parseInt(bytes.subarray(offset, end).toString('ascii').split(';')[0], 16);
    expect(Number.isFinite(length)).toBe(true);
    if (length === 0) return Buffer.concat(chunks).toString();
    chunks.push(bytes.subarray(end + 2, end + 2 + length));
    offset = end + 2 + length + 2;
  }
  throw new Error('Incomplete HTTP response from isolated client');
}

async function requestFrom(deployment: Deployment, id: string, target: string, extra: Record<string, string> = {}) {
  const invalidPassword = 'Invalid_test_' + randomUUID();
  const body = JSON.stringify({ login: 'proxy.' + randomUUID(), password: invalidPassword });
  const path = target === 'frontend' ? '/api/enterprise/auth/login' : '/enterprise/auth/login';
  const request = [`POST ${path} HTTP/1.1`, `Host: ${target}`, 'Connection: close', 'Accept: application/json',
    'Content-Type: application/json', `Content-Length: ${Buffer.byteLength(body)}`,
    ...Object.entries(extra).map(([name, value]) => `${name}: ${value}`), '', body].join('\r\n');
  const raw = await deployment.docker(['exec', '-i', id, 'bash', '-c', 'exec 3<>/dev/tcp/"$1"/"$2"; cat >&3; cat <&3', 'bash', target, target === 'frontend' ? '80' : '8080'], request);
  const delimiter = raw.indexOf('\r\n\r\n');
  expect(delimiter).toBeGreaterThan(0);
  const headers = raw.slice(0, delimiter).split('\r\n');
  const status = Number(headers[0].split(' ')[1]);
  const encoded = raw.slice(delimiter + 4);
  const text = headers.some(header => /transfer-encoding:.*chunked/i.test(header)) ? decodeChunked(encoded) : encoded;
  expect(text.includes(invalidPassword)).toBe(false);
  expect(/"(?:password|credential|token|hash|resetCode)"\s*:/i.test(text)).toBe(false);
  const result = JSON.parse(text);
  const correlation = headers.find(header => /^x-correlation-id:/i.test(header))?.split(':')[1].trim();
  expect(result.correlationId).toBe(correlation);
  return { status, errorCode: result.errorCode };
}

test('桌面 MCP 目录在原路径鉴权，不重定向到带斜杠的地址', async ({ admin }) => {
  const response = await fetch(admin.deployment.baseURL + '/api/desktop/ai/mcp', { redirect: 'manual' });
  expect(response.status).toBe(401);
  expect(response.headers.has('location')).toBe(false);
  expect((await response.json()).correlationId).toBeTruthy();
});

test('真实 Nginx 代理区分客户端，伪造来源头无法绕过限流', async ({ admin, deployment }) => {
  test.setTimeout(180_000);
  const clients: string[] = [];
  const image = await deployment.compose(['images', '-q', 'backend']);
  const address = (id: string) => deployment.docker(['inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', id]);
  const hasSource = async (ip: string) => {
    const hash = createHash('sha256').update(ip).digest('hex');
    const keys = await deployment.compose(['exec', '-T', 'redis', 'sh', '-c', 'REDISCLI_AUTH="$REDIS_PASSWORD" redis-cli --scan --pattern "$1"', 'sh', '*enterprise:source:sha256:' + hash]);
    return keys.length > 0;
  };
  const before = await deployment.sql('select user_id,version,auth_version from sys_user order by user_id; select count(*) from enterprise_audit; select count(*) from enterprise_delivery;');
  try {
    for (let i = 0; i < 2; i++) {
      const id = await deployment.docker(['run', '--detach', '--rm', '--network', deployment.project + '_default',
        '--label', 'com.daswork.test-run=' + process.env.MANAGEMENT_TEST_RUN_ID,
        '--label', 'com.daswork.test-client=true',
        '--label', 'com.docker.compose.project=' + deployment.project,
        '--name', deployment.project + '-client-' + i, '--entrypoint', 'bash', image, '-c', 'exec sleep 600']);
      clients.push(id);
    }
    const [a, b] = await Promise.all(clients.map(address));
    expect(a).not.toBe(b);
    await test.step('独立客户端拥有独立限流桶', async () => {
      for (let i = 0; i < 60; i++) expect(await requestFrom(deployment, clients[0], 'frontend')).toEqual({ status: 401, errorCode: 'INVALID_CREDENTIALS' });
      expect(await requestFrom(deployment, clients[0], 'frontend')).toEqual({ status: 429, errorCode: 'LOGIN_THROTTLED' });
      expect(await requestFrom(deployment, clients[1], 'frontend')).toEqual({ status: 401, errorCode: 'INVALID_CREDENTIALS' });
      expect(await hasSource(a)).toBe(true); expect(await hasSource(b)).toBe(true);
      expect(await hasSource(await address(await deployment.compose(['ps', '-q', 'frontend'])))).toBe(false);
    });
    await test.step('Nginx 覆盖伪造头，直接访问后端仍按真实来源限流', async () => {
      const forgedHeaders: Record<string, string>[] = [{ 'X-Real-IP': '198.51.100.40' }, { 'X-Forwarded-For': '198.51.100.41' }, { 'X-Real-IP': '198.51.100.40', 'X-Forwarded-For': '198.51.100.41' }];
      for (const extra of forgedHeaders) {
        expect((await requestFrom(deployment, clients[0], 'frontend', extra)).status).toBe(429);
      }
      expect((await requestFrom(deployment, clients[0], 'backend', { 'X-Real-IP': '203.0.113.40', 'X-Forwarded-For': '203.0.113.41' })).status).toBe(429);
      for (const ip of ['198.51.100.40', '198.51.100.41', '203.0.113.40', '203.0.113.41']) expect(await hasSource(ip)).toBe(false);
    });
    const session = await admin.login('test.admin');
    expect((await session.get('/enterprise/auth/me')).role).toBe('ENTERPRISE_ADMIN');
    expect(await deployment.sql('select user_id,version,auth_version from sys_user order by user_id; select count(*) from enterprise_audit; select count(*) from enterprise_delivery;')).toBe(before);
    const logs = await deployment.compose(['logs', '--no-color', 'backend']);
    expect(logs.includes(password)).toBe(false);
    expect(/\$(?:argon2(?:id|i|d)\$|2[aby]\$[0-9]{2}\$)/.test(logs)).toBe(false);
  } finally {
    for (const id of clients) await deployment.docker(['rm', '--force', id]);
  }
});
