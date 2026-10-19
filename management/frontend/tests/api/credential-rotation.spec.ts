import { randomBytes, randomUUID } from 'node:crypto';
import { holdDatabaseLock } from '../fixtures/credential-faults.js';
import { test, expect, command, type Deployment, type Enterprise } from '../fixtures/enterprise.js';

type Rotation = 'OUTER' | 'INNER' | 'BOTH';
type Keys = ReturnType<typeof originalKeys>;
function originalKeys(deployment: Deployment) {
  return {
    outerId: deployment.env.TEST_COMMAND_KEY_ID,
    outer: deployment.env.TEST_COMMAND_KEYS,
    innerId: deployment.env.TEST_SECRET_FINGERPRINT_KEY_ID,
    inner: deployment.env.TEST_SECRET_FINGERPRINT_KEYS,
    newOuterId: 'rotation-outer-' + randomUUID(),
    newOuter: randomBytes(32).toString('base64'),
    newInnerId: 'rotation-inner-' + randomUUID(),
    newInner: randomBytes(32).toString('base64')
  };
}
function configure(deployment: Deployment, keys: Keys, rotation: Rotation, missing?: 'OUTER' | 'INNER' | 'BOTH') {
  deployment.env.TEST_COMMAND_KEY_ID = rotation === 'INNER' ? keys.outerId : keys.newOuterId;
  deployment.env.TEST_SECRET_FINGERPRINT_KEY_ID = rotation === 'OUTER' ? keys.innerId : keys.newInnerId;
  deployment.env.TEST_COMMAND_KEYS = `${missing === 'OUTER' || missing === 'BOTH' ? '' : keys.outer + ','}${keys.newOuterId}:${keys.newOuter}`;
  deployment.env.TEST_SECRET_FINGERPRINT_KEYS = `${missing === 'INNER' || missing === 'BOTH' ? '' : keys.inner + ','}${keys.newInnerId}:${keys.newInner}`;
}
async function restoreKeys(deployment: Deployment, keys: Keys) {
  deployment.env.TEST_COMMAND_KEY_ID = keys.outerId;
  deployment.env.TEST_COMMAND_KEYS = `${keys.outer},${keys.newOuterId}:${keys.newOuter}`;
  deployment.env.TEST_SECRET_FINGERPRINT_KEY_ID = keys.innerId;
  deployment.env.TEST_SECRET_FINGERPRINT_KEYS = `${keys.inner},${keys.newInnerId}:${keys.newInner}`;
  await deployment.restartBackend();
}
async function draft(admin: Enterprise, material: string, suffix: string) {
  const provider = await admin.post('/enterprise/ai/providers', {
    commandId: randomUUID(),
    reason: '凭据两层轮换验收',
    name: '轮换 Provider ' + suffix,
    protocolProfileId: 'OPENAI_CHAT_COMPLETIONS_V1',
    endpoint: 'https://api.provider.test/v1'
  });
  const preview = await admin.post('/enterprise/ai/impacts:preview', {
    action: 'CREDENTIAL_REPLACE',
    targetId: provider.id,
    expectedVersion: provider.version,
    proposed: { fields: [{ name: 'apiKey', action: 'REPLACE' }] }
  });
  return {
    path: '/enterprise/ai/providers/' + provider.id + '/credentials:replace',
    providerId: provider.id,
    input: command({
      expectedVersion: provider.version,
      previewId: preview.previewId,
      fields: [{ field: 'apiKey', action: 'REPLACE', value: material }]
    })
  };
}
async function stamp(deployment: Deployment, commandId: string) {
  return deployment.sql(`select json_build_object('secretRef',s.secret_ref,'version',s.credential_version::text,
    'actor',s.actor_id::text,'baseVersion',s.base_credential_version::text,'createdAt',s.created_at,
    'fingerprint',s.secret_fingerprint,'innerKey',s.fingerprint_key_id,'innerAlgorithm',s.algorithm,'innerCanonical',s.canonical_version,
    'outerHash',c.request_hash,'outerKey',c.command_hash_key_id,'outerAlgorithm',c.hash_algorithm,'outerCanonical',c.canonical_version)::text
    from enterprise_ai_secret_staging_claim s join enterprise_command_claim c on c.command_id=s.command_id
    where s.command_id='${commandId}'`);
}
async function census(deployment: Deployment) {
  return deployment.sql(`select json_build_object('versions',(select count(*) from enterprise_ai_provider_secret_version),
    'staging',(select count(*) from enterprise_ai_secret_staging_claim),'operations',(select count(*) from enterprise_ai_operation),
    'credentialReceipts',(select count(*) from enterprise_command where command_type='AI_CREDENTIAL_REPLACE'),
    'credentialAudits',(select count(*) from enterprise_audit where action like 'AI_CREDENTIAL_%'),
    'outbox',(select count(*) from enterprise_ai_integration_outbox))::text`);
}
async function files(deployment: Deployment) {
  return deployment.compose([
    'exec',
    '-T',
    'backend',
    'sh',
    '-c',
    'find /var/lib/daswork/provider-secrets/store -maxdepth 1 -type f -name "*.secret" -printf "%f\\n" | sort'
  ]);
}
async function completed(admin: Enterprise, operationId: string) {
  await expect
    .poll(async () => (await admin.get('/enterprise/ai/operations/' + operationId)).state, { timeout: 30_000 })
    .toBe('SUCCEEDED');
}
async function assertSafe(deployment: Deployment, keys: Keys, materials: string[]) {
  const secrets = [
    ...materials,
    keys.newOuter,
    keys.newInner,
    ...[keys.outer, keys.inner, deployment.env.TEST_SECRET_ENCRYPTION_KEYS].flatMap(ring =>
      ring.split(',').map(entry => entry.split(':')[1])
    )
  ];
  const logs = await deployment.compose(['logs', '--no-log-prefix', 'backend']);
  expect(
    secrets.some(secret => logs.includes(secret)),
    'application logs omit submitted materials and all test keys'
  ).toBe(false);
  for (const table of [
    'enterprise_command',
    'enterprise_command_claim',
    'enterprise_ai_secret_staging_claim',
    'enterprise_ai_provider_secret_version',
    'enterprise_ai_operation',
    'enterprise_ai_integration_outbox',
    'enterprise_audit',
    'sys_oper_log'
  ]) {
    const rows = await deployment.sql(`select coalesce(jsonb_agg(to_jsonb(t))::text,'[]') from ${table} t`);
    expect(
      secrets.some(secret => rows.includes(secret)),
      table + ' omits secret values'
    ).toBe(false);
  }
}

test('真实 HTTP：已受理凭据在内外单独/同时轮换及缺历史密钥后保持原回执', async ({ admin, deployment }) => {
  test.setTimeout(900_000);
  const keys = originalKeys(deployment),
    materials = ['  密钥 ' + randomUUID() + '  '];
  try {
    const original = await draft(admin, materials[0], 'original');
    const accepted = await admin.post(original.path, original.input, 202);
    await completed(admin, accepted.operationId);
    const originalStamp = await stamp(deployment, original.input.commandId);
    for (const rotation of ['OUTER', 'INNER', 'BOTH'] as const) {
      configure(deployment, keys, rotation);
      await deployment.restartBackend();
      const before = await census(deployment),
        beforeFiles = await files(deployment);
      const replayed = await Promise.all(
        Array.from({ length: 4 }, () => admin.post(original.path, original.input, 202))
      );
      for (const receipt of replayed) expect(receipt).toEqual(accepted);
      expect(
        (
          await admin.post(
            original.path,
            { ...original.input, fields: [{ field: 'apiKey', action: 'REPLACE', value: materials[0].trim() }] },
            409
          )
        ).errorCode
      ).toBe('COMMAND_CONFLICT');
      expect((await admin.post(original.path, { ...original.input, reason: '同号改变普通字段' }, 409)).errorCode).toBe(
        'COMMAND_CONFLICT'
      );
      expect(await stamp(deployment, original.input.commandId)).toBe(originalStamp);
      expect(await census(deployment)).toBe(before);
      expect(await files(deployment)).toBe(beforeFiles);
      materials.push('轮换后新材料 ' + randomUUID());
      const fresh = await draft(admin, materials.at(-1)!, rotation);
      const next = await admin.post(fresh.path, fresh.input, 202);
      await completed(admin, next.operationId);
      const freshStamp = JSON.parse(await stamp(deployment, fresh.input.commandId));
      expect(freshStamp.outerKey).toBe(rotation === 'INNER' ? keys.outerId : keys.newOuterId);
      expect(freshStamp.innerKey).toBe(rotation === 'OUTER' ? keys.innerId : keys.newInnerId);
    }
    for (const missing of ['OUTER', 'INNER', 'BOTH'] as const) {
      configure(deployment, keys, 'BOTH', missing);
      await deployment.restartBackend();
      const before = await census(deployment),
        beforeFiles = await files(deployment);
      expect((await admin.post(original.path, original.input, 503)).errorCode).toBe('COMMAND_VERIFICATION_UNAVAILABLE');
      expect((await admin.get('/enterprise/commands/' + original.input.commandId)).result).toEqual(accepted);
      expect((await admin.get('/enterprise/ai/operations/' + accepted.operationId)).state).toBe('SUCCEEDED');
      expect(await stamp(deployment, original.input.commandId)).toBe(originalStamp);
      expect(await census(deployment)).toBe(before);
      expect(await files(deployment)).toBe(beforeFiles);
    }
    configure(deployment, keys, 'BOTH');
    await deployment.restartBackend();
    expect(await admin.post(original.path, original.input, 202)).toEqual(accepted);
    expect(await stamp(deployment, original.input.commandId)).toBe(originalStamp);
    await assertSafe(deployment, keys, materials);
  } finally {
    await restoreKeys(deployment, keys);
  }
});

for (const rotation of ['OUTER', 'INNER', 'BOTH'] as const) {
  for (const state of ['ONLY_CLAIM', 'STAGED_CLAIM'] as const) {
    test(`真实 HTTP：${state} 在 ${rotation} 轮换/缺历史密钥后恢复原命令`, async ({ admin, deployment }) => {
      test.setTimeout(420_000);
      const keys = originalKeys(deployment),
        material = ' 原始材料 ' + randomUUID() + ' ';
      let unlock: (() => Promise<void>) | undefined;
      let pending: Promise<any> | undefined;
      try {
        const item = await draft(admin, material, state);
        if (state === 'ONLY_CLAIM') {
          // The PG barrier is observed before the volume is made unavailable; stageClaimed then fails after handoff commits.
          const lockKey = 608212;
          unlock = await holdDatabaseLock(deployment, lockKey);
          await deployment.sql(`create function t06_claim_barrier() returns trigger language plpgsql as $$ begin
            if new.command_id='${item.input.commandId}' then perform pg_advisory_xact_lock(${lockKey});end if;return new;end $$;
            create trigger t06_claim_barrier before insert on enterprise_command_claim for each row execute function t06_claim_barrier();`);
          pending = admin.post(item.path, item.input, 503);
          void pending.catch(() => undefined);
          await Promise.race([
            expect
              .poll(
                () =>
                  deployment.sql(
                    `select count(*) from pg_locks where locktype='advisory' and objid=${lockKey} and not granted`
                  ),
                { timeout: 15_000 }
              )
              .toBe('1'),
            pending.then(() => {
              throw new Error('Credential request returned before the PG handoff barrier');
            })
          ]);
          await deployment.compose([
            'exec',
            '-T',
            'backend',
            'chmod',
            '0500',
            '/var/lib/daswork/provider-secrets/store'
          ]);
          await unlock();
          unlock = undefined;
          expect((await pending).errorCode).toBe('SECRET_STORE_UNAVAILABLE');
          pending = undefined;
          await deployment.compose([
            'exec',
            '-T',
            'backend',
            'chmod',
            '0700',
            '/var/lib/daswork/provider-secrets/store'
          ]);
          await deployment.sql(
            'drop trigger t06_claim_barrier on enterprise_command_claim;drop function t06_claim_barrier();'
          );
          expect(await files(deployment)).toBe('');
        } else {
          await deployment.sql(`create function t06_accept_fault() returns trigger language plpgsql as $$ begin
            if new.origin_command_id='${item.input.commandId}' then raise exception 'injected acceptance rollback';end if;return new;end $$;
            create trigger t06_accept_fault before insert on enterprise_ai_operation for each row execute function t06_accept_fault();`);
          try {
            expect((await admin.post(item.path, item.input, 503)).errorCode).toBe('SERVICE_UNAVAILABLE');
          } finally {
            await deployment.sql(
              'drop trigger t06_accept_fault on enterprise_ai_operation;drop function t06_accept_fault();'
            );
          }
          expect((await files(deployment)).split('\n')).toHaveLength(1);
        }
        expect(await deployment.sql('select count(*) from enterprise_command_claim')).toBe('1');
        expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('0');
        expect(
          await deployment.sql("select count(*) from enterprise_command where command_type='AI_CREDENTIAL_REPLACE'")
        ).toBe('0');
        const originalStamp = await stamp(deployment, item.input.commandId);
        const before = await census(deployment),
          beforeFiles = await files(deployment);
        configure(deployment, keys, rotation, rotation);
        await deployment.restartBackend();
        expect((await admin.post(item.path, item.input, 503)).errorCode).toBe('COMMAND_VERIFICATION_UNAVAILABLE');
        expect(await stamp(deployment, item.input.commandId)).toBe(originalStamp);
        expect(await census(deployment)).toBe(before);
        expect(await files(deployment)).toBe(beforeFiles);
        configure(deployment, keys, rotation);
        await deployment.restartBackend();
        expect(
          (
            await admin.post(
              item.path,
              { ...item.input, fields: [{ field: 'apiKey', action: 'REPLACE', value: 'different-' + randomUUID() }] },
              409
            )
          ).errorCode
        ).toBe('COMMAND_CONFLICT');
        expect(await census(deployment)).toBe(before);
        expect(await files(deployment)).toBe(beforeFiles);
        const results = await Promise.all(Array.from({ length: 3 }, () => admin.post(item.path, item.input, 202)));
        for (const result of results) expect(result).toEqual(results[0]);
        await completed(admin, results[0].operationId);
        expect(await stamp(deployment, item.input.commandId)).toBe(originalStamp);
        expect((await files(deployment)).split('\n')).toHaveLength(1);
        expect(await deployment.sql('select count(*) from enterprise_ai_provider_secret_version')).toBe('1');
        expect(await deployment.sql('select count(*) from enterprise_ai_operation')).toBe('1');
        expect(
          await deployment.sql("select count(*) from enterprise_command where command_type='AI_CREDENTIAL_REPLACE'")
        ).toBe('1');
        expect(await admin.post(item.path, item.input, 202)).toEqual(results[0]);
        await assertSafe(deployment, keys, [material]);
      } finally {
        if (unlock) await unlock();
        await pending?.catch(() => undefined);
        await deployment.compose([
          'exec',
          '-T',
          'backend',
          'sh',
          '-c',
          'if [ -d /var/lib/daswork/provider-secrets/store ]; then chmod 0700 /var/lib/daswork/provider-secrets/store; fi'
        ]);
        await deployment.sql(
          'drop trigger if exists t06_claim_barrier on enterprise_command_claim;drop function if exists t06_claim_barrier();drop trigger if exists t06_accept_fault on enterprise_ai_operation;drop function if exists t06_accept_fault();'
        );
        await restoreKeys(deployment, keys);
      }
    });
  }
}
