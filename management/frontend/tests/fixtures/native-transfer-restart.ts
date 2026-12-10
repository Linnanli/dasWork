import { randomUUID } from 'node:crypto';
import type { NativeProfileDeployment } from './native-profile-deployment.js';
import { command, expect, type Enterprise } from './enterprise.js';

export async function verifyNativeTransferRestart({
  deployment,
  admin,
  employeeId,
  destination,
  modelRoute
}: {
  deployment: NativeProfileDeployment;
  admin: Enterprise;
  employeeId: string;
  destination: string;
  modelRoute: string;
}) {
  expect(employeeId).toMatch(/^[0-9]+$/);
  expect(destination).toMatch(/^[0-9]+$/);
  expect(modelRoute).toMatch(/^[a-zA-Z0-9_-]+$/);
  const personPath = '/enterprise/people/' + employeeId;
  const person = await admin.get(personPath);
  const ref = await deployment.sql(`select s.ref from enterprise_ai_desktop_session s join enterprise_ai_session_key k
    on k.session_ref=s.ref where s.actor_id=${employeeId} and s.revoked_at is null and k.native_fingerprint is not null`);
  expect(ref).toMatch(/^[0-9a-f-]{36}$/);
  await expect.poll(() => deployment.sql(`select access_state = 'APPLIED'
    and access_applied->'routes' = jsonb_build_array('${modelRoute}'::text)
    from enterprise_ai_session_key where session_ref='${ref}'`), { timeout: 45_000 }).toBe('t');
  const team = await deployment.sql(`select team_id from enterprise_ai_native_subject
    where subject_type='DEPARTMENT' and subject_id=${destination}`);
  expect(team).toMatch(/^[0-9a-zA-Z_-]+$/);
  const key = () =>
    deployment.nativeSql(
      `select md5(token || expires::text),team_id from "LiteLLM_VerificationToken" where key_alias='dw-session-${ref}'`
    );
  const [identity, originalTeam] = (await key()).split('|');
  expect(identity).toMatch(/^[0-9a-f]{32}$/);
  expect(originalTeam).not.toBe(team);
  const backend = await deployment.compose(['ps', '-q', 'backend']);
  expect(backend).toMatch(/^[0-9a-f]{64}$/);
  const startedAt = () => deployment.docker(['inspect', '--format', '{{.State.StartedAt}}', backend]);
  const firstStart = await startedAt();
  const gate = 'transfer-restart-' + randomUUID();
  const lock = deployment
    .nativeSql(`
    begin;
    set application_name='${gate}';
    select 1 from "LiteLLM_VerificationToken" where key_alias='dw-session-${ref}' for update;
    select pg_sleep(90);
    rollback;
  `)
    .then(
      () => 'released',
      () => 'interrupted'
    );
  let killed = false;
  let operationId: string;
  try {
    await expect
      .poll(
        () =>
          deployment.nativeSql(`select exists(select 1 from pg_stat_activity
      where application_name='${gate}' and wait_event='PgSleep')`),
        { timeout: 10_000 }
      )
      .toBe('t');
    const accepted = await admin.api(
      'PUT',
      personPath,
      command({
        expectedVersion: person.version,
        departmentId: destination,
        name: person.name,
        postIds: person.postIds
      }),
      202
    );
    operationId = accepted.operationId;
    expect(operationId).toMatch(/^[0-9a-f-]{36}$/);
    await expect.poll(async () => {
      const state = await deployment.sql(`select write_steps->'KEY:${ref}'->>'state' from enterprise_ai_operation
        where id='${operationId}'`);
      const blocked = state === 'SENDING' && await deployment.nativeSql(`select exists(
        select 1 from pg_stat_activity backend
        cross join lateral unnest(pg_blocking_pids(backend.pid)) lock(holder_pid)
        join pg_stat_activity holder on holder.pid=lock.holder_pid where holder.application_name='${gate}')`) === 't';
      return { state, blocked };
    }, { timeout: 25_000, intervals: [200, 350] }).toEqual({ state: 'SENDING', blocked: true });
    await deployment.docker(['kill', '--signal', 'SIGKILL', backend]);
    killed = true;
    expect(await deployment.docker(['inspect', '--format', '{{.State.ExitCode}}', backend])).toBe('137');
  } finally {
    await deployment.nativeSql(`select pg_cancel_backend(pid) from pg_stat_activity where application_name='${gate}'`);
    await lock;
    if (killed) {
      await deployment.compose(['start', 'backend']);
      await deployment.waitReady();
    }
  }
  expect(await startedAt()).not.toBe(firstStart);
  await expect
    .poll(async () => (await admin.get('/enterprise/ai/operations/' + operationId)).state, { timeout: 75_000 })
    .toBe('SUCCEEDED');
  expect(
    await deployment.sql(`select write_steps->'KEY:${ref}'->>'writes' from enterprise_ai_operation
    where id='${operationId}'`)
  ).toBe('1');
  expect((await admin.get(personPath)).departmentId).toBe(destination);
  expect(await key()).toBe(identity + '|' + team);
}
