import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { test, expect, command, password, Enterprise, type Deployment } from '../fixtures/enterprise.js';

// Transport helpers operate only on the worker-owned Redis; credentials travel via stdin.
const redis = (deployment: Deployment, script: string, input: string) => deployment.compose([
  'exec', '-T', 'redis', 'sh', '-c', 'export REDISCLI_AUTH="$REDIS_PASSWORD"; ' + script
], input);
async function session(deployment: Deployment, token: string) {
  const keys = (await redis(deployment, 'IFS= read -r pattern; redis-cli --scan --pattern "$pattern"', '*token-session*' + token + '*\n')).split('\n').filter(Boolean);
  expect(keys.length).toBe(1);
  return { key: keys[0], raw: await redis(deployment, 'IFS= read -r key; redis-cli --raw GET "$key"', keys[0] + '\n') };
}
const timestamp = (raw: string, field: string) => Number(raw.match(new RegExp('"' + field + '"\\s*:\\s*(?:\\["java.lang.Long",\\s*)?(-?\\d+)'))?.[1]);
async function setTimestamp(deployment: Deployment, token: string, field: string, value: number) {
  const prior = await session(deployment, token);
  const pattern = new RegExp('("' + field + '"\\s*:\\s*(?:\\["java.lang.Long",\\s*)?)(-?\\d+)');
  expect(pattern.test(prior.raw)).toBe(true);
  // Modify just the timestamp to preserve Java Long identifiers exceeding JS integer precision.
  const updated = prior.raw.replace(pattern, (_all, prefix) => prefix + value);
  await redis(deployment, 'IFS= read -r key; redis-cli -x SET "$key"; redis-cli EXPIRE "$key" 28800', prior.key + '\n' + updated);
}

test('初始化状态与首位管理员不一致时阻断开放', async ({ admin, enterprise, deployment }) => {
  await admin.get('/enterprise/auth/me');
  await deployment.sql('update enterprise_instance set first_admin_id=null where id=1');
  expect((await enterprise.get('/enterprise/setup/status')).state).toBe('BLOCKED');
  await enterprise.post('/enterprise/setup', { enterpriseName: '测试企业', login: 'second.admin', name: '错误初始化', password, confirmPassword: password, commandId: randomUUID() }, 409);
  expect(await deployment.sql('select count(*) from sys_user')).toBe('1');
});

test('真实初始及重置凭据遵守期限、密码长度和旧会话撤销', async ({ admin, deployment }) => {
  const person = await admin.person('password.worker', (await admin.department('AUTH')).id);
  const hours = Number(await deployment.sql(`select extract(epoch from expires_at-created_at)/3600 from enterprise_delivery where id='${person.deliveryId}'`));
  expect(Math.abs(hours - 72)).toBeLessThan(0.01);
  const initial = (await admin.post(`/enterprise/deliveries/${person.deliveryId}/claim`, {})).items[0].credential;
  const limited = await admin.login(person.login, initial);
  await limited.get('/enterprise/people', 403);
  for (const value of ['A'.repeat(14), 'A'.repeat(129), '123456789012345']) {
    await limited.post('/enterprise/auth/change-password', { password: value, confirmPassword: value, commandId: randomUUID() }, 400);
  }
  const longPassword = (' 中文 ' + randomBytes(100).toString('base64url')).slice(0, 128);
  const active = new Enterprise(deployment, (await limited.post('/enterprise/auth/change-password', { password: longPassword, confirmPassword: longPassword, commandId: randomUUID() })).token);
  await limited.get('/enterprise/auth/me', 401);
  await admin.login(person.login, longPassword);
  expect(await deployment.sql(`select password like '$argon2id$%' from sys_user where user_id=${person.id}`)).toBe('t');
  const current = await admin.get('/enterprise/people/' + person.id);
  const issued = await admin.post(`/enterprise/people/${person.id}/credentials`, command({ expectedVersion: current.version, kind: 'RESET' }));
  const minutes = Number(await deployment.sql(`select extract(epoch from expires_at-created_at)/60 from enterprise_delivery where id='${issued.deliveryId}'`));
  expect(Math.abs(minutes - 30)).toBeLessThan(0.1);
  await active.get('/enterprise/auth/me', 401);
  const resetCode = (await admin.post(`/enterprise/deliveries/${issued.deliveryId}/claim`, {})).items[0].credential;
  const reset = new Enterprise(deployment, (await admin.post('/enterprise/auth/reset-login', { login: person.login, code: resetCode })).token);
  await deployment.sql(`update sys_user set credential_expires_at=now()-interval '1 second' where user_id=${person.id}`);
  await reset.get('/enterprise/auth/me', 401);
  await admin.post('/enterprise/auth/reset-login', { login: person.login, code: resetCode }, 401);
});

test('待设置账号重发初始凭据撤销前代，停用再启用保持待设置状态', async ({ admin, deployment }) => {
  let person = await admin.person('pending.worker', (await admin.department('AUTH')).id);
  const initial = (await admin.post(`/enterprise/deliveries/${person.deliveryId}/claim`, {})).items[0].credential;
  const limited = await admin.login(person.login, initial);
  const replacement = await admin.post(`/enterprise/people/${person.id}/credentials`, command({ expectedVersion: person.version, kind: 'INITIAL' }));
  await limited.get('/enterprise/auth/me', 401);
  await admin.post('/enterprise/auth/login', { login: person.login, password: initial }, 401);
  const next = (await admin.post(`/enterprise/deliveries/${replacement.deliveryId}/claim`, {})).items[0].credential;
  const session = await admin.login(person.login, next);
  await deployment.sql(`update sys_user set credential_expires_at=now()-interval '1 second' where user_id=${person.id}`);
  await session.get('/enterprise/auth/me', 401);
  await admin.post('/enterprise/auth/login', { login: person.login, password: next }, 401);
  person = await admin.get('/enterprise/people/' + person.id);
  person = await admin.post(`/enterprise/people/${person.id}/status`, command({ expectedVersion: person.version, state: 'DISABLED', confirmationLogin: person.login }));
  await admin.post(`/enterprise/people/${person.id}/credentials`, command({ expectedVersion: person.version, kind: 'INITIAL' }), 400);
  person = await admin.post(`/enterprise/people/${person.id}/status`, command({ expectedVersion: person.version, state: 'ACTIVE', confirmationLogin: person.login }));
  expect(person.state).toBe('PENDING');
});

test('真实会话的轮询不续期，交互只延长空闲期，两个期限均会失效', async ({ admin, deployment }) => {
  const login = await admin.login('test.admin'), now = Math.floor(Date.now() / 1000);
  const absolute = timestamp((await session(deployment, login.token)).raw, 'enterpriseExpiresAt');
  expect(Math.abs(absolute - now - 8 * 3600)).toBeLessThanOrEqual(5);
  await setTimestamp(deployment, login.token, 'enterpriseLastActivity', now - 1790);
  await login.get('/enterprise/auth/me'); await login.get('/enterprise/departments');
  expect(timestamp((await session(deployment, login.token)).raw, 'enterpriseLastActivity')).toBe(now - 1790);
  await login.post('/enterprise/auth/activity', {});
  expect(timestamp((await session(deployment, login.token)).raw, 'enterpriseLastActivity')).toBeGreaterThanOrEqual(now);
  expect(timestamp((await session(deployment, login.token)).raw, 'enterpriseExpiresAt')).toBe(absolute);
  await setTimestamp(deployment, login.token, 'enterpriseLastActivity', now - 1801);
  await login.get('/enterprise/auth/me', 401);
  const next = await admin.login('test.admin');
  await setTimestamp(deployment, next.token, 'enterpriseExpiresAt', now - 1);
  await next.get('/enterprise/auth/me', 401);
});

test('账号第五次失败开始等待，第十次锁定十五分钟，管理解锁解除账号等待', async ({ admin, deployment }) => {
  const person = await admin.person('locked.worker', (await admin.department('AUTH')).id);
  await admin.activate(person);
  const hash = createHash('sha256').update(person.login).digest('hex');
  for (let i = 1; i <= 10; i++) {
    if (i > 5) await redis(deployment, 'IFS= read -r pattern; key=$(redis-cli --scan --pattern "$pattern"); redis-cli HSET "$key" waitUntil 0', '*enterprise:login:sha256:' + hash + '\n');
    const result = await admin.post('/enterprise/auth/login', { login: person.login, password: 'invalid_' + randomUUID() }, i < 5 ? 401 : 429);
    if (i === 5) expect(result.retryAfterSeconds).toBe(1);
    if (i === 10) expect(result.retryAfterSeconds).toBe(900);
  }
  const current = await admin.get('/enterprise/people/' + person.id);
  await admin.post(`/enterprise/people/${person.id}/unlock`, command({ expectedVersion: current.version }));
  await admin.login(person.login);
});
