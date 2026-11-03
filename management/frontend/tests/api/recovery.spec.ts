import { randomUUID } from 'node:crypto';
import { test, expect, command, password, Enterprise, type Deployment } from '../fixtures/enterprise.js';
import { recover } from '../fixtures/recovery.js';

const identity = async (deployment: Deployment, account: string) => JSON.parse(await deployment.sql(`select coalesce((select json_build_object(
  'id',u.user_id::text,'state',u.account_status,'kind',u.credential_kind,'generation',u.credential_generation,
  'authVersion',u.auth_version,'version',u.version,'personalFingerprint',md5(u.password),
  'temporaryFingerprint',md5(coalesce(u.credential_hash,'')),'role',r.role_key)
  from sys_user u join sys_user_role ur using(user_id) join sys_role r using(role_id)
  where u.user_name='${account}'),'null'::json)`));
const organization = (deployment: Deployment) => deployment.sql(`select md5(json_build_object('people',(select json_agg(x order by user_id) from
  (select user_id,user_name,nick_name,dept_id,job_number,email,del_flag from sys_user) x), 'roles',(select json_agg(x order by user_id,role_id) from sys_user_role x),
  'scopes',(select json_agg(x order by user_id,dept_id) from enterprise_management_scope x),'departments',(select json_agg(x order by dept_id) from sys_dept x))::text)`);
const marker = async (deployment: Deployment) => Number(await deployment.sql('select coalesce(max(id),0) from enterprise_audit'));
const history = (deployment: Deployment, end: number) => deployment.sql(`select md5(coalesce(string_agg(to_jsonb(a)::text,'' order by id),'')) from enterprise_audit a where id<=${end}`);
const audits = async (deployment: Deployment, after: number) => JSON.parse(await deployment.sql(`select coalesce(json_agg(x),'[]') from
  (select actor_login,action,result,object_id,after_value->>'eventId' event_id,after_value->>'errorCode' error_code,
  after_value->>'operatorUid' operator_uid from enterprise_audit where id>${after} order by id) x`));

async function rejected(deployment: Deployment, account: string, error: string, confirmation = account, reason = '隔离恢复拒绝测试') {
  const before = await identity(deployment, account), snapshot = await organization(deployment), end = await marker(deployment), digest = await history(deployment, end);
  const result = await recover(deployment, account, reason, confirmation, error);
  expect(await identity(deployment, account)).toEqual(before);
  expect(await organization(deployment)).toBe(snapshot); expect(await history(deployment, end)).toBe(digest);
  const events = await audits(deployment, end);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ action: 'RECOVER_ADMIN', result: 'FAILED', error_code: error,
    operator_uid: '0', event_id: result.eventIds[0], object_id: before && error !== 'CONFIRMATION_REQUIRED' ? before.id : 'login:' + account });
  expect(events[0].actor_login).toMatch(/^os:0:/);
}

test('真实恢复终端拒绝不存在、确认不符和停用管理员，独立记录失败审计', async ({ admin, deployment }) => {
  test.setTimeout(240_000);
  await rejected(deployment, 'cli.absent', 'RECOVERY_NOT_ALLOWED');
  await rejected(deployment, 'test.admin', 'CONFIRMATION_REQUIRED', 'wrong.confirmation');
  let disabled = await admin.person('cli.disabled', (await admin.department('CLI')).id);
  await admin.activate(disabled); disabled = await admin.get('/enterprise/people/' + disabled.id);
  disabled = await admin.api('PUT', `/enterprise/people/${disabled.id}/role`, command({ expectedVersion: disabled.version, role: 'ENTERPRISE_ADMIN', managementScopes: [] }));
  await admin.post(`/enterprise/people/${disabled.id}/status`, command({ expectedVersion: disabled.version, state: 'DISABLED', confirmationLogin: disabled.login }));
  await rejected(deployment, disabled.login, 'RECOVERY_NOT_ALLOWED');
});

test('重复终端恢复只轮换凭据和会话，恢复密码仅能进入改密流程', async ({ admin, deployment }) => {
  test.setTimeout(240_000);
  let previous = admin;
  const snapshot = await organization(deployment);
  for (let i = 0; i < 2; i++) {
    const before = await identity(deployment, 'test.admin'), end = await marker(deployment), digest = await history(deployment, end);
    const result = await recover(deployment, 'test.admin', '隔离恢复成功测试');
    const after = await identity(deployment, 'test.admin');
    expect(after).toMatchObject({ state: before.state, role: before.role, kind: 'RECOVERY', generation: before.generation + 1, authVersion: before.authVersion + 1 });
    expect(await organization(deployment)).toBe(snapshot); expect(await history(deployment, end)).toBe(digest);
    const events = await audits(deployment, end);
    expect(events).toHaveLength(2);
    expect(events[0]).toMatchObject({ action: 'RECOVER_ADMIN', result: 'SUCCESS', operator_uid: '0', event_id: result.eventIds[0], object_id: before.id });
    expect(events[1]).toMatchObject({ action: 'CLAIM_CREDENTIAL', result: 'SUCCESS', object_id: before.id });
    await previous.get('/enterprise/auth/me', 401);
    const limited = await admin.login('test.admin', result.credential);
    await limited.get('/enterprise/people', 403);
    const commandId = randomUUID();
    const changed = await limited.post('/enterprise/auth/change-password', { password, confirmPassword: password, commandId });
    previous = new Enterprise(deployment, changed.token);
    await limited.get('/enterprise/auth/me', 401);
    await admin.post('/enterprise/auth/login', { login: 'test.admin', password: result.credential }, 401);
    await previous.get('/enterprise/people');
    expect((await previous.get('/enterprise/commands/' + commandId)).result).toEqual({
      id: before.id, state: 'ACTIVE', version: after.version + 1, authVersion: after.authVersion + 1
    });
    const persistent = await deployment.sql("select coalesce(string_agg(result::text,''),'') from enterprise_command")
      + await deployment.sql("select coalesce(string_agg(before_value::text || after_value::text,''),'') from enterprise_audit");
    expect(persistent.includes(result.credential) || persistent.includes(password)).toBe(false);
    expect(/\$(?:argon2(?:id|i|d)\$|2[aby]\$[0-9]{2}\$)/.test(persistent)).toBe(false);
  }
});

test('恢复成功审计写入故障回滚凭据，失败审计在独立事务提交', async ({ admin, deployment }) => {
  test.setTimeout(180_000);
  const reason = '恢复审计故障测试';
  await admin.get('/enterprise/auth/me');
  const deliveries = await deployment.sql('select count(*) from enterprise_delivery');
  await deployment.sql(`create function test_recovery_fault() returns trigger language plpgsql as $$ begin
    if new.action='RECOVER_ADMIN' and new.result='SUCCESS' and new.reason='${reason}' then raise exception 'test recovery audit fault'; end if;
    return new; end; $$; create trigger test_recovery_fault before insert on enterprise_audit for each row execute function test_recovery_fault();`);
  try {
    await rejected(deployment, 'test.admin', 'RECOVERY_FAILED', 'test.admin', reason);
    expect(await deployment.sql('select count(*) from enterprise_delivery')).toBe(deliveries);
    await admin.get('/enterprise/auth/me');
  } finally { await deployment.sql('drop trigger test_recovery_fault on enterprise_audit; drop function test_recovery_fault();'); }
});
