import { randomUUID } from 'node:crypto';
import type { Deployment } from './enterprise.js';

export type GrantSubject = 'ENTERPRISE' | 'DEPARTMENT' | 'USER';

function positiveId(value: string) {
  if (!/^[1-9][0-9]{0,18}$/.test(value)) throw new Error('Invalid model grant fixture ID');
  return value;
}

/** Seeds persisted grants in the isolated test database and wakes the real permission projection. */
export async function seedExistingGrant(
  deployment: Deployment,
  type: GrantSubject,
  subject: string,
  modelIds: string[]
) {
  if (!['ENTERPRISE', 'DEPARTMENT', 'USER'].includes(type)) throw new Error('Invalid model grant fixture subject');
  const id = positiveId(subject);
  const values = modelIds.map(model => `('${type}',${id},${positiveId(model)},'ALLOW')`);
  await deployment.sql(`
    begin;
    select id from enterprise_instance where id=1 for update;
    delete from enterprise_ai_model_grant_item where subject_type='${type}' and subject_id=${id};
    insert into enterprise_ai_model_grant(subject_type,subject_id,allow_mode,version)
      values('${type}',${id},'EXPLICIT',1)
      on conflict(subject_type,subject_id) do update set allow_mode='EXPLICIT',
        version=enterprise_ai_model_grant.version+1,updated_at=now();
    ${values.length ? `insert into enterprise_ai_model_grant_item(subject_type,subject_id,model_id,permission) values ${values.join(',')};` : ''}
    update enterprise_ai_control_state set version=version+1,policy_epoch=policy_epoch+1,updated_at=now() where instance_id=1;
    insert into enterprise_ai_control_outbox(id,event_type,target_type,target_id,aggregate_version,control_version,policy_epoch,organization_version)
      select '${randomUUID()}','GRANT_CHANGED','${type}',${id},g.version,c.version,c.policy_epoch,c.organization_version
      from enterprise_ai_control_state c
      join enterprise_ai_model_grant g on g.subject_type='${type}' and g.subject_id=${id}
      where c.instance_id=1;
    commit;
  `);
}

type SessionAccess = {
  batchId: string;
  sessions: number;
  keyIdentityUnknown: number;
  nativeReadbackMatched: number;
  writeUnknown: number;
  retryRequired: number;
  pending: number;
  failureCodes: string[];
  teams: { total: number; applied: number; writeUnknown: number };
};

/** Read-only assertions for runtime effects, with no calls to the retired diagnostics API. */
export async function observeExistingSessionAccess(
  deployment: Deployment,
  type: 'USER' | 'DEPARTMENT',
  subject: string
) {
  const id = positiveId(subject);
  const department = type === 'DEPARTMENT';
  const result = await deployment.sql(`
    with current_batch as (
      select h.batch_id from enterprise_ai_native_permission_head h
      join enterprise_ai_native_permission_scope d on d.batch_id=h.batch_id
      where h.instance_id=1 and d.subject_type='${department ? 'DEPARTMENT' : 'USER'}' and d.subject_id=${id}
        and enterprise_ai_native_permission_batch_current(h.batch_id)
    ), scopes as (
      select d.*,coalesce((select jsonb_agg(distinct r.route collate "C" order by r.route collate "C")
       from jsonb_array_elements(d.models) model
       cross join lateral enterprise_ai_native_permission_route(model.value) r(route)),'[]'::jsonb) routes
      from enterprise_ai_native_permission_scope d join current_batch b on b.batch_id=d.batch_id
    ), keys as (
      select k.native_fingerprint,k.access_state,k.access_failure,
        coalesce(k.native_fingerprint is not null and (k.access_state is null or k.access_state='APPLIED')
          and ((coalesce(k.access_applied,k.specification)->'binding')-'policyEpoch'-'organizationVersion')=
              (enterprise_ai_native_permission_current_binding(u.user_id)-'policyEpoch'-'organizationVersion')
          and coalesce(k.access_applied,k.specification)->'routes'=d.routes,false) confirmed
      from enterprise_ai_session_key k join enterprise_ai_desktop_session s on s.ref=k.session_ref
      join sys_user u on u.user_id=s.actor_id
      left join scopes d on d.subject_type='USER' and d.subject_id=u.user_id and not d.removed
      where s.purpose='NORMAL' and s.revoked_at is null and s.expires_at>now() and u.auth_version=s.auth_version
        and (k.native_expires_at is null or k.native_expires_at>now())
        and ${department ? `u.dept_id=${id}` : `u.user_id=${id}`}
    ), teams as (
      select case when m.team_access_routes=d.routes then m.team_access_state end state,
             case when m.team_access_routes=d.routes then m.team_access_failure end failure
      from scopes d join enterprise_ai_native_subject m using (subject_type,subject_id)
      where m.instance_id=1 and m.subject_type='DEPARTMENT' and m.state='VERIFIED'
        and d.subject_id=${department ? id : `(select dept_id from sys_user where user_id=${id})`}
    )
    select json_build_object(
      'batchId',b.batch_id,'sessions',count(k.*),'keyIdentityUnknown',count(k.*) filter(where native_fingerprint is null),
      'nativeReadbackMatched',count(k.*) filter(where confirmed),
      'writeUnknown',count(k.*) filter(where access_state in ('PENDING','UNKNOWN')),
      'retryRequired',count(k.*) filter(where access_state='FAILED'),
      'pending',count(k.*) filter(where native_fingerprint is not null and not confirmed and access_state is null),
      'failureCodes',coalesce((select json_agg(value) from
        (select access_failure value from keys where access_failure is not null
         union select failure from teams where failure is not null) reasons),'[]'::json),
      'teams',(select json_build_object('total',count(*),'applied',count(*) filter(where state='APPLIED'),
        'writeUnknown',count(*) filter(where state in ('PENDING','UNKNOWN'))) from teams))
    from current_batch b left join keys k on true group by b.batch_id;
  `);
  return result ? (JSON.parse(result) as SessionAccess) : null;
}
