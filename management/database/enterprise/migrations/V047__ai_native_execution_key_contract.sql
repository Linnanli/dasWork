-- Historical intents remain legacy. Upgrade invents no Key, delivery, native qualification or money row.
alter table enterprise_ai_native_credential drop constraint enterprise_ai_native_credential_route_check;
alter table enterprise_ai_native_credential
 add column contract_version varchar(32) not null default 'LEGACY_PACKAGE_V1' check(contract_version in ('LEGACY_PACKAGE_V1','LITELLM_NATIVE_V1')),
 add column native_user_id bigint references sys_user(user_id),
 add column native_model_id bigint,
 add column native_model_revision bigint,
 add column native_price_revision bigint,
 add column native_binding jsonb,
 add foreign key(native_model_id,native_model_revision,native_price_revision)
    references enterprise_ai_native_model_revision(model_id,model_revision,price_revision),
 add constraint enterprise_ai_execution_key_contract check(
    (contract_version='LEGACY_PACKAGE_V1' and route ~ '^m-[1-9][0-9]*-r-[1-9][0-9]*$'
        and native_user_id is null and native_model_id is null and native_model_revision is null and native_price_revision is null and native_binding is null)
    or (contract_version='LITELLM_NATIVE_V1' and native_user_id>0 and native_model_id>0 and native_model_revision>0 and native_price_revision>0
        and native_user_id is not null and native_model_id is not null and native_model_revision is not null and native_price_revision is not null
        and native_binding is not null and jsonb_typeof(native_binding)='object'
        and route='dw-model-'||native_model_id||'-r'||native_model_revision||'-p'||native_price_revision));

-- Same trusted business ancestry as Java; retained-source check only, never a qualification issuer.
create function enterprise_ai_native_key_binding(actor bigint) returns jsonb language plpgsql volatile as $$
declare enterprise enterprise_instance; control enterprise_ai_control_state; organization text; employee text;
    current_dept bigint; parent bigint; seen bigint[]='{}'; tags jsonb='[]'; tag text; team text; direct_team text;
begin
 select * into enterprise from enterprise_instance where id=1;
 select * into control from enterprise_ai_control_state where instance_id=1;
 if enterprise.root_dept_id is null or enterprise.organization_version<>control.organization_version then return null; end if;
 select dept_id into current_dept from sys_user where user_id=actor and del_flag='0' and status='0' and account_status='ACTIVE' and credential_kind is null;
 if current_dept is null then return null; end if;
 select native_id into organization from enterprise_ai_native_subject where subject_type='ORGANIZATION' and subject_id=1 and instance_id=1 and state='VERIFIED';
 select native_id into employee from enterprise_ai_native_subject where subject_type='USER' and subject_id=actor and instance_id=1 and state='VERIFIED' and organization_id=organization;
 if organization is null or employee is null then return null; end if;
 loop
    if current_dept=any(seen) or cardinality(seen)>1000 then return null; end if;
    seen=array_append(seen,current_dept);
    select parent_id into parent from sys_dept where dept_id=current_dept and status='0' and del_flag='0';
    if not found then return null; end if;
    select native_id,team_id into tag,team from enterprise_ai_native_subject where subject_type='DEPARTMENT' and subject_id=current_dept
        and instance_id=1 and state='VERIFIED' and organization_id=organization;
    if tag is null or team is null then return null; end if;
    if direct_team is null then direct_team=team; end if;
    tags=jsonb_build_array(tag)||tags;
    exit when current_dept=enterprise.root_dept_id;
    if parent<=0 or parent is null then return null; end if;
    current_dept=parent;
 end loop;
 return jsonb_build_object('organizationId',organization,'userId',employee,'teamId',direct_team,'ancestorTags',tags,
    'organizationVersion',control.organization_version,'policyEpoch',control.policy_epoch);
end $$;
create function enterprise_ai_native_execution_key_is_current(credential uuid) returns boolean language sql volatile as $$
 select exists(select 1 from enterprise_ai_native_credential c join enterprise_ai_binding b on b.id=c.binding_id
    join enterprise_ai_task t on t.id=b.task_id join enterprise_ai_model m on m.id=b.model_id
    join enterprise_ai_price_revision p on (p.model_id,p.model_revision,p.revision)=(c.native_model_id,c.native_model_revision,c.native_price_revision)
    join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(p.model_id,p.model_revision,p.revision)
    where c.id=credential and c.contract_version='LITELLM_NATIVE_V1' and t.subject_type='USER' and t.subject_id=c.native_user_id::text and b.purpose='BUSINESS'
    and b.model_id=c.native_model_id and b.model_revision=c.native_model_revision and c.route=n.route
    and m.active_revision=c.native_model_revision and m.active_price_revision=c.native_price_revision and p.cost_source='LITELLM_NATIVE' and p.currency='CNY'
    and exists(select 1 from enterprise_ai_native_model_credential mc join enterprise_ai_native_provider_credential source on source.operation_id=mc.credential_operation_id
        join enterprise_ai_operation o on o.id=source.operation_id join enterprise_ai_provider provider on provider.id=source.provider_id
        where (mc.model_id,mc.model_revision,mc.price_revision)=(n.model_id,n.model_revision,n.price_revision)
        and source.send_state='SEND_CLAIMED' and source.write_ack_at is not null and not o.cancel_requested and o.state not in ('FAILED','CANCELLED')
        and provider.state<>'ARCHIVED' and not exists(select 1 from enterprise_ai_native_credential_reference_fence f
            where f.provider_id=source.provider_id and f.credential_version=source.credential_version))
    and c.native_binding=enterprise_ai_native_key_binding(c.native_user_id));
$$;
create or replace function enterprise_ai_native_credential_guard() returns trigger language plpgsql as $$
declare owner record;
begin
 if tg_op='DELETE' then raise exception 'retained native credential'; end if;
 if tg_op='INSERT' then
  if new.state<>'ISSUING' or new.version<>1 or new.created_at>clock_timestamp() or new.created_at<clock_timestamp()-interval '10 seconds' then raise exception 'invalid initial credential intent'; end if;
 else
  if (to_jsonb(new)-array['state','version','send_started_at','native_fingerprint','native_expires_at','cleanup_state'])<>(to_jsonb(old)-array['state','version','send_started_at','native_fingerprint','native_expires_at','cleanup_state'])
   or new.version<>old.version+1 or (old.send_started_at is not null and new.send_started_at is distinct from old.send_started_at)
   or (old.native_fingerprint is not null and (new.native_fingerprint is distinct from old.native_fingerprint or new.native_expires_at is distinct from old.native_expires_at)) then raise exception 'immutable credential owner or native evidence'; end if;
  if not ((old.state='ISSUING' and new.state in ('ISSUE_UNKNOWN','REVOKED')) or (old.state='ISSUE_UNKNOWN' and new.state in ('ACTIVE','REVOKED'))
   or (old.state='ACTIVE' and new.state in ('REVOKED','EXPIRED')) or (old.state in ('REVOKED','EXPIRED') and new.state=old.state and old.cleanup_state='PENDING')) then raise exception 'credential transition cannot revive or repeat create'; end if;
  if old.send_started_at is null and new.send_started_at is not null and (new.state<>'ISSUE_UNKNOWN' or new.send_started_at>clock_timestamp() or new.send_started_at<clock_timestamp()-interval '10 seconds') then raise exception 'send intent must precede the single side effect'; end if;
  if new.cleanup_state='CONFIRMED' and new.native_fingerprint is null and new.send_started_at is not null then raise exception 'unknown send cannot be declared absent'; end if;
 end if;
 if tg_op='INSERT' or new.state='ACTIVE' then
  select l.*,b.state binding_state,b.model_id,b.model_revision from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.id=new.lease_id into owner;
  if not found or owner.binding_id<>new.binding_id or owner.task_id<>new.task_id or owner.generation<>new.generation or owner.session_ref<>new.session_ref
   or owner.execution_instance_id<>new.execution_instance_id or owner.state<>'LIVE' or owner.expires_at<=clock_timestamp()
   or owner.binding_state not in ('PENDING','ACTIVE') or new.route<>(case when new.contract_version='LITELLM_NATIVE_V1' then 'dw-model-'||owner.model_id||'-r'||owner.model_revision||'-p'||new.native_price_revision else 'm-'||owner.model_id||'-r-'||owner.model_revision end) then raise exception 'credential differs from original temporal owner'; end if;
  if new.state='ACTIVE' and ((owner.binding_state<>'ACTIVE' and not (owner.binding_state='PENDING' and enterprise_ai_prepared_credential_source_is_current(new.binding_id))) or new.native_expires_at<=clock_timestamp() or not exists(select 1 from enterprise_ai_native_delivery d where d.id=new.delivery_id and d.credential_id=new.id and d.state='AVAILABLE' and d.expires_at>clock_timestamp() and d.expires_at<=least(new.native_expires_at,owner.expires_at))) then raise exception 'credential activation needs original bounded delivery'; end if;
 end if;
 return new;
end $$;

create function enterprise_ai_native_execution_key_guard() returns trigger language plpgsql as $$
declare credential uuid;
begin
 if tg_table_name='enterprise_ai_native_credential' then
    if new.contract_version='LEGACY_PACKAGE_V1' then
        if tg_op='INSERT' and exists(select 1 from enterprise_ai_binding b where b.id=new.binding_id and (
            exists(select 1 from enterprise_ai_native_model_mapping n where n.model_id=b.model_id and n.model_revision=b.model_revision)
            or exists(select 1 from enterprise_ai_price_revision pr join enterprise_ai_model m on m.id=b.model_id
                left join enterprise_ai_generation_preparation p on p.binding_id=b.id
                where pr.model_id=b.model_id and pr.model_revision=b.model_revision
                and pr.revision=coalesce(p.price_revision,m.active_price_revision) and pr.cost_source='LITELLM_NATIVE')))
        then raise exception 'native mapping cannot issue a legacy Key'; end if;
        return null;
    end if;
    if tg_op='UPDATE' and new.state not in ('ISSUE_UNKNOWN','ACTIVE') then return null; end if;
    credential=new.id;
 else
    if new.state='INVALIDATED' then return null; end if;
    credential=new.credential_id;
    if not exists(select 1 from enterprise_ai_native_credential c where c.id=credential and c.contract_version='LITELLM_NATIVE_V1') then return null; end if;
 end if;
 if not enterprise_ai_native_execution_key_is_current(credential) then raise exception 'native Key subject or price snapshot is no longer current'; end if;
 return null;
end $$;
-- Deferred checks see the complete row and reject changed ownership before send/consumption commits.
create constraint trigger enterprise_ai_native_execution_key_commit after insert or update on enterprise_ai_native_credential
 deferrable initially deferred for each row execute function enterprise_ai_native_execution_key_guard();
create constraint trigger enterprise_ai_native_execution_delivery_commit after insert or update on enterprise_ai_native_delivery
 deferrable initially deferred for each row execute function enterprise_ai_native_execution_key_guard();
