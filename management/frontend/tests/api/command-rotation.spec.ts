import { createHmac, randomBytes } from 'node:crypto';
import { test, expect, command } from '../fixtures/enterprise.js';

function canonical(value: any): any {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical(value[key])]));
  return value;
}

test('导入部分提交后停止并轮换，原占用和历史回执经真实 HTTP 恢复', async ({ admin, enterprise, deployment }) => {
  test.setTimeout(420_000);
  const oldKey = deployment.env.TEST_COMMAND_KEY;
  const newKey = randomBytes(32).toString('base64');
  const batch = await admin.preview([['ROTATE1', '轮换一', ''], ['ROTATE2', '轮换二', '']], 'DEPARTMENTS');
  const input = command({ expectedVersion: batch.version });
  const pending = batch.rows[1];
  const rowId = `${batch.batchId}:row:${pending.rowNumber}`;
  const rowInput = { kind: batch.kind, mode: batch.mode, values: pending.values, parseErrors: pending.parseErrors,
    before: pending.before, reason: input.reason };
  const hash = createHmac('sha256', Buffer.from(newKey, 'base64')).update(JSON.stringify(canonical({
    type: 'IMPORT_ROW', target: `${batch.batchId}:${pending.rowNumber}`, input: rowInput
  }))).digest('hex');
  // Emulate a new writer's valid claim being visible to an old writer without that historical key.
  // The claim remains intact throughout recovery; no digest or receipt is rewritten.
  await deployment.sql(`create function t02_rotation_stop() returns trigger language plpgsql as $$ begin
    if new.command_id='${batch.batchId}:row:${batch.rows[0].rowNumber}' then
      insert into enterprise_command_claim(command_id,actor_id,request_hash,command_hash_key_id,hash_algorithm,canonical_version)
      values('${rowId}',new.actor_id,'${hash}','test-command-v2','HMAC_SHA256','COMMAND_JSON_V1');
    end if; return new; end; $$;
    create trigger t02_rotation_stop after insert on enterprise_command for each row execute function t02_rotation_stop();`);
  try {
    const error = await admin.post(`/enterprise/imports/${batch.batchId}/commit`, input, 503);
    expect(error.errorCode).toBe('COMMAND_VERIFICATION_UNAVAILABLE');
    expect(await deployment.sql(`select state from enterprise_import_batch where id='${batch.batchId}'`)).toBe('COMMITTING');
    expect(await deployment.sql(`select count(*) from enterprise_import_row where batch_id='${batch.batchId}'`)).toBe('1');
    expect(await deployment.sql(`select count(*) from sys_dept where dept_code in ('ROTATE1','ROTATE2')`)).toBe('1');
  } finally {
    await deployment.sql('drop trigger t02_rotation_stop on enterprise_command; drop function t02_rotation_stop();');
  }
  await deployment.compose(['stop', 'backend']);
  deployment.env.TEST_COMMAND_KEY_ID = 'test-command-v2';
  deployment.env.TEST_COMMAND_KEYS = `test-command-v1:${oldKey},test-command-v2:${newKey}`;
  deployment.env.TEST_JWT_SECRET = randomBytes(48).toString('hex');
  await deployment.restartBackend();
  const current = await enterprise.login('test.admin');
  const result = await current.post(`/enterprise/imports/${batch.batchId}/commit`, input);
  expect(result.counts.added).toBe(2);
  expect(await current.post(`/enterprise/imports/${batch.batchId}/commit`, input)).toEqual(result);
  expect(await deployment.sql(`select command_hash_key_id from enterprise_command where command_id='${input.commandId}'`)).toBe('test-command-v1');
  expect(await deployment.sql(`select command_hash_key_id from enterprise_command_claim where command_id='${input.commandId}'`)).toBe('test-command-v1');
  expect(await deployment.sql(`select command_hash_key_id from enterprise_command where command_id='${rowId}'`)).toBe('test-command-v2');
  expect(await deployment.sql(`select count(*) from enterprise_audit where action='IMPORT_COMMIT' and object_id='${batch.batchId}'`)).toBe('1');
  const fresh = command({ code: 'ROTATE3', name: '轮换后新命令' });
  await current.post('/enterprise/departments', fresh);
  expect(await deployment.sql(`select command_hash_key_id from enterprise_command where command_id='${fresh.commandId}'`)).toBe('test-command-v2');
  deployment.env.TEST_COMMAND_KEYS = `test-command-v2:${newKey}`;
  await deployment.restartBackend();
  const missingHistory = await enterprise.login('test.admin');
  expect((await missingHistory.post(`/enterprise/imports/${batch.batchId}/commit`, input, 503)).errorCode).toBe('COMMAND_VERIFICATION_UNAVAILABLE');
  expect((await missingHistory.get('/enterprise/commands/' + input.commandId)).result).toEqual(result);
  expect(await deployment.sql(`select count(*) from enterprise_import_row where batch_id='${batch.batchId}'`)).toBe('2');
  const logs = await deployment.compose(['logs', '--no-log-prefix', 'backend']);
  expect([oldKey, newKey, deployment.env.TEST_JWT_SECRET].some(secret => logs.includes(secret))).toBe(false);
  deployment.env.TEST_COMMAND_KEYS = `test-command-v1:${oldKey},test-command-v2:${newKey}`;
  await deployment.restartBackend();
});
