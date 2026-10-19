import { randomUUID } from 'node:crypto';
import { test, expect, command } from '../fixtures/enterprise.js';
import { secretMaintenance } from '../fixtures/secrets.js';

test('真实 HTTP 凭据与本机维护 CLI：停写跨进程保持，丢卷恢复身份和原回执', async ({ admin, deployment }) => {
  test.setTimeout(480_000);
  const material = 'isolated-provider-material-' + randomUUID();
  const provider = await admin.post('/enterprise/ai/providers', {
    commandId: randomUUID(),
    reason: '隔离凭据卷维护验证',
    name: '维护测试 Provider',
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  });
  const path = '/enterprise/ai/providers/' + provider.id;
  const preview = await admin.post('/enterprise/ai/impacts:preview', {
    action: 'CREDENTIAL_REPLACE',
    targetId: provider.id,
    expectedVersion: '1',
    proposed: { fields: [{ name: 'apiKey', action: 'REPLACE' }] }
  });
  const input = command({
    expectedVersion: '1',
    previewId: preview.previewId,
    fields: [{ field: 'apiKey', action: 'REPLACE', value: material }]
  });
  const accepted = await admin.post(path + '/credentials:replace', input, 202);
  await expect
    .poll(async () => (await admin.get('/enterprise/ai/operations/' + accepted.operationId)).state, { timeout: 30_000 })
    .toBe('SUCCEEDED');
  const maintenance = randomUUID();
  const paused = await secretMaintenance(deployment, 'secrets-pause', { '--maintenance': maintenance }, [material]);
  const volume = paused.fields.volumeId;
  expect(volume).toMatch(/^[0-9a-f-]{36}$/);
  expect(paused.fields.state).toBe('FROZEN');
  expect((await admin.get('/enterprise/ai/capabilities')).readiness.credentialReady).toBe(false);
  expect(await admin.post(path + '/credentials:replace', input, 202)).toEqual(accepted);
  const backup = await secretMaintenance(
    deployment,
    'secrets-backup',
    { '--maintenance': maintenance, '--volume': volume, '--file': '/var/lib/daswork/provider-secrets/verified.sealed' },
    [material]
  );
  expect(backup.fields.backupId).toMatch(/^[0-9a-f-]{36}$/);
  const backupInfo = await secretMaintenance(
    deployment,
    'secrets-backup-info',
    { '--maintenance': maintenance, '--volume': volume, '--file': '/var/lib/daswork/provider-secrets/verified.sealed' },
    [material]
  );
  expect(backupInfo.fields.backupId).toBe(backup.fields.backupId);
  await deployment.compose([
    'exec',
    '-T',
    'backend',
    'sh',
    '-c',
    'mv /var/lib/daswork/provider-secrets/store /var/lib/daswork/provider-secrets/lost-store'
  ]);
  await deployment.restartBackend();
  expect((await admin.get('/enterprise/ai/capabilities')).readiness.credentialReady).toBe(false);
  expect(await deployment.sql('select volume_id::text from enterprise_ai_secret_volume')).toBe(volume);
  expect(await deployment.sql('select state from enterprise_ai_secret_volume')).toBe('FROZEN');
  const restored = await secretMaintenance(
    deployment,
    'secrets-restore',
    {
      '--maintenance': maintenance,
      '--volume': volume,
      '--file': '/var/lib/daswork/provider-secrets/verified.sealed',
      '--backup': backup.fields.backupId
    },
    [material]
  );
  expect(restored.fields.state).toBe('FROZEN');
  const inventory = await secretMaintenance(
    deployment,
    'secrets-inventory',
    { '--maintenance': maintenance, '--volume': volume, '--limit': '10' },
    [material]
  );
  expect(inventory.records).toBe(1);
  await secretMaintenance(deployment, 'secrets-resume', { '--maintenance': maintenance, '--volume': volume }, [
    material
  ]);
  expect((await admin.get('/enterprise/ai/capabilities')).readiness.credentialReady).toBe(true);
  expect(await admin.post(path + '/credentials:replace', input, 202)).toEqual(accepted);
  expect(
    await deployment.sql(
      "select count(*) from enterprise_audit where actor_login='os:0:root' and action in ('AI_SECRET_VOLUME_PAUSE','AI_SECRET_VOLUME_RESUME')"
    )
  ).toBe('2');
  expect(
    await deployment.sql(
      "select count(*) from enterprise_audit where actor_login='os:0:root' and action in ('AI_SECRET_VOLUME_BACKUP','AI_SECRET_VOLUME_RESTORE')"
    )
  ).toBe('2');
  expect(await deployment.sql(`select count(*) from enterprise_command where command_id='${input.commandId}'`)).toBe(
    '1'
  );
  expect(await deployment.sql('select count(*) from enterprise_ai_provider_secret_version')).toBe('1');
  const reconciled = await secretMaintenance(
    deployment,
    'secrets-reconcile',
    { '--reconciliation': randomUUID(), '--limit': '1' },
    [material]
  );
  expect(reconciled.fields.scanned).toBe('1');
  expect(reconciled.fields.protected).toBe('1');
  expect(reconciled.fields.destroyed).toBe('0');
  expect(await deployment.sql('select count(*) from enterprise_ai_secret_orphan')).toBe('0');
  expect(await admin.post(path + '/credentials:replace', input, 202)).toEqual(accepted);
  const logs = await deployment.compose(['logs', '--no-log-prefix', 'backend']);
  expect(logs.includes(material)).toBe(false);
});
