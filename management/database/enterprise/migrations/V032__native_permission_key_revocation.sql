-- Monotonic business revocation reuses original credential cleanup. No native/fleet success is inferred here.
create function enterprise_ai_native_permission_current_binding(employee bigint) returns jsonb language sql stable as $function$
    with recursive path as (
        select d.dept_id,d.parent_id,0 depth,array[d.dept_id] seen from sys_user u join sys_dept d on d.dept_id=u.dept_id
            where u.user_id=employee and u.del_flag='0' and u.status='0' and u.account_status='ACTIVE' and u.credential_kind is null
                and d.del_flag='0' and d.status='0'
        union all
        select d.dept_id,d.parent_id,p.depth+1,p.seen||d.dept_id from path p join sys_dept d on d.dept_id=p.parent_id
            where d.del_flag='0' and d.status='0' and not d.dept_id=any(p.seen)
    ), tags as (
        select jsonb_agg(s.native_id order by p.depth desc) value,count(*) size from path p
            join enterprise_ai_native_subject s on s.subject_type='DEPARTMENT' and s.subject_id=p.dept_id and s.state='VERIFIED'
            join enterprise_ai_native_subject o on o.subject_type='ORGANIZATION' and o.subject_id=1 and o.native_id=s.organization_id and o.state='VERIFIED'
    )
    select jsonb_build_object('organizationId',o.native_id,'userId',s.native_id,'teamId',d.team_id,'ancestorTags',tags.value,
        'organizationVersion',c.organization_version,'policyEpoch',c.policy_epoch)
    from enterprise_instance i join enterprise_ai_control_state c on c.instance_id=i.id
        join sys_user u on u.user_id=employee
        join enterprise_ai_native_subject o on o.subject_type='ORGANIZATION' and o.subject_id=1 and o.state='VERIFIED'
        join enterprise_ai_native_subject s on s.subject_type='USER' and s.subject_id=u.user_id and s.organization_id=o.native_id and s.state='VERIFIED'
        join enterprise_ai_native_subject d on d.subject_type='DEPARTMENT' and d.subject_id=u.dept_id and d.organization_id=o.native_id and d.state='VERIFIED'
        cross join tags
    where i.id=1 and c.organization_version=i.organization_version and tags.size=(select count(*) from path) and tags.size>0
        and exists(select 1 from path where parent_id=0 and dept_id=i.root_dept_id);
$function$;
comment on function enterprise_ai_native_permission_current_binding(bigint) is
    'Local current native budget path only; not model qualification, native enforcement or dispatch authority.';

create table enterprise_ai_native_permission_key_revocation (
    credential_id uuid primary key references enterprise_ai_native_credential(id),
    batch_id uuid not null references enterprise_ai_native_permission_batch(id),
    delivery_id uuid not null,
    credential_version bigint not null check(credential_version>0),
    reason varchar(32) not null check(reason in ('MODEL_NOT_PERMITTED','BINDING_CHANGED')),
    expected_binding jsonb,
    created_at timestamptz not null default clock_timestamp(),
    check((reason='BINDING_CHANGED')=(expected_binding is not null)),
    check(expected_binding is null or jsonb_typeof(expected_binding)='object')
);
create index enterprise_ai_native_permission_key_revocation_batch on enterprise_ai_native_permission_key_revocation(batch_id);

create function enterprise_ai_native_permission_key_revocation_guard() returns trigger language plpgsql as $function$
declare original enterprise_ai_native_credential%rowtype; allowed boolean;
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_REVOCATION_RETAINED'; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into original from enterprise_ai_native_credential where id=new.credential_id for update;
    if not found or original.state not in ('ISSUING','ISSUE_UNKNOWN','ACTIVE') or original.contract_version<>'LITELLM_NATIVE_V1'
        or (new.delivery_id,new.credential_version)<>(original.delivery_id,original.version)
        or not exists(select 1 from enterprise_ai_native_permission_head h join enterprise_ai_native_permission_batch b on b.id=h.batch_id
            join enterprise_ai_control_state c on c.instance_id=h.instance_id join enterprise_instance i on i.id=c.instance_id
            where b.id=new.batch_id and (b.control_version,b.policy_epoch,b.organization_version)=(c.version,c.policy_epoch,c.organization_version)
                and c.organization_version=i.organization_version)
    then raise exception 'NATIVE_PERMISSION_REVOCATION_SOURCE_UNAVAILABLE'; end if;
    select exists(select 1 from enterprise_ai_native_permission_scope s cross join lateral jsonb_array_elements(s.models) allowed_route(value)
        where s.batch_id=new.batch_id and s.subject_type='USER' and s.subject_id=original.native_user_id and not s.removed
            and allowed_route.value->>'modelId'=original.native_model_id::text and allowed_route.value->>'modelRevision'=original.native_model_revision::text
            and allowed_route.value->>'priceRevision'=original.native_price_revision::text) into allowed;
    if new.reason='MODEL_NOT_PERMITTED' and allowed or new.reason='BINDING_CHANGED' and (
        not allowed or new.expected_binding is distinct from enterprise_ai_native_permission_current_binding(original.native_user_id)
        or new.expected_binding-array['organizationVersion','policyEpoch']=original.native_binding-array['organizationVersion','policyEpoch'])
    then raise exception 'NATIVE_PERMISSION_REVOCATION_REASON_INVALID'; end if;
    new.created_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_permission_key_revocation_guard before insert or update or delete
    on enterprise_ai_native_permission_key_revocation for each row execute function enterprise_ai_native_permission_key_revocation_guard();

create function enterprise_ai_native_permission_key_revocation_complete() returns trigger language plpgsql as $function$
begin
    if not exists(select 1 from enterprise_ai_native_credential c where c.id=new.credential_id and c.state='REVOKED'
        and c.version>new.credential_version and c.cleanup_state=case when c.send_started_at is null then 'CONFIRMED' else 'PENDING' end
        and not exists(select 1 from enterprise_ai_native_delivery d where d.id=c.delivery_id and d.state<>'INVALIDATED'))
    then raise exception 'NATIVE_PERMISSION_REVOCATION_NOT_COMMITTED'; end if;
    return new;
end $function$;
create constraint trigger enterprise_ai_native_permission_key_revocation_complete after insert
    on enterprise_ai_native_permission_key_revocation deferrable initially deferred for each row
    execute function enterprise_ai_native_permission_key_revocation_complete();
comment on table enterprise_ai_native_permission_key_revocation is
    'Immutable desired-batch revocation of original execution Keys, including unsent/unknown/pending candidates; original cleanup state remains separate from native fleet enforcement.';
