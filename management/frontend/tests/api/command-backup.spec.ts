import { randomUUID } from 'node:crypto';
import { test, expect } from '../fixtures/enterprise.js';

test('真实 PG 备份恢复保留命令、占用和迁移证据，重启后原编号不重做', async ({ admin, deployment }) => {
  test.setTimeout(300_000);
  const commandId = randomUUID();
  const input = {
    commandId,
    reason: '备份恢复原命令',
    name: '备份供应商',
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  };
  const result = await admin.post('/enterprise/ai/providers', input);
  const evidence = () =>
    deployment.sql(`select md5(json_build_object(
    'command',(select to_jsonb(c) from enterprise_command c where command_id='${commandId}'),
    'claim',(select to_jsonb(c) from enterprise_command_claim c where command_id='${commandId}'),
    'provider',(select to_jsonb(p) from enterprise_ai_provider p where id=${result.id}),
    'audit',(select json_agg(to_jsonb(a) order by id) from enterprise_audit a),
    'schema',(select json_agg(to_jsonb(s) order by version) from enterprise_schema_history s))::text)`);
  const before = await evidence();
  let stopped = false;
  try {
    await deployment.compose(['stop', 'backend']);
    stopped = true;
    await deployment.compose([
      'exec',
      '-T',
      'postgres',
      'pg_dump',
      '-Fc',
      '--no-owner',
      '-U',
      'enterprise_test',
      '-d',
      'enterprise_test',
      '-f',
      '/tmp/t02-command-backup.dump'
    ]);
    await deployment.sql("update enterprise_ai_provider set name='恢复前额外写入',version=version+1;");
    expect(await evidence()).not.toBe(before);
    await deployment.compose([
      'exec',
      '-T',
      'postgres',
      'pg_restore',
      '--clean',
      '--if-exists',
      '--no-owner',
      '-U',
      'enterprise_test',
      '-d',
      'enterprise_test',
      '/tmp/t02-command-backup.dump'
    ]);
    expect(await evidence()).toBe(before);
    await deployment.restartBackend();
    stopped = false;
    expect(await admin.post('/enterprise/ai/providers', input)).toEqual(result);
    expect((await admin.get('/enterprise/commands/' + commandId)).result).toEqual(result);
    expect(await evidence()).toBe(before);
    expect(await deployment.sql('select count(*) from enterprise_ai_provider')).toBe('1');
    expect(await deployment.sql("select count(*) from enterprise_audit where action='AI_PROVIDER_CREATE'")).toBe('1');
  } finally {
    if (stopped) await deployment.restartBackend();
    await deployment.compose(['exec', '-T', 'postgres', 'rm', '-f', '/tmp/t02-command-backup.dump']);
  }
});
