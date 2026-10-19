-- Retirement is an irreversible catalog fact, not a resource deletion or a billing completion.
-- Both application commands and direct SQL admissions serialize at the existing enterprise/control root.
create view enterprise_ai_revision_retirement_dependency as
select g.model_id,g.model_revision revision,'GENERATION'::varchar dependency_type,
    'generation:'||g.task_id||':'||g.generation dependency_id,'GENERATION_NOT_CLOSED'::varchar reason,false unknown
from enterprise_ai_generation g where g.state<>'CLOSED'
union all
select b.model_id,b.model_revision,'BINDING',b.id::text,'BINDING_NOT_REVOKED',false
from enterprise_ai_binding b where b.state in ('PENDING','ACTIVE')
union all
select b.model_id,b.model_revision,'LEASE',l.id::text,'LEASE_NOT_REVOKED',false
from enterprise_ai_binding_lease l join enterprise_ai_binding b on b.id=l.binding_id where l.state='LIVE'
union all
select b.model_id,b.model_revision,'CREDENTIAL',c.id::text,'NATIVE_CREDENTIAL_NOT_CLEANED',c.state='ISSUE_UNKNOWN'
from enterprise_ai_native_credential c join enterprise_ai_binding b on b.id=c.binding_id
where c.cleanup_state<>'CONFIRMED'
union all
select q.model_id,q.revision,q.owner_type,q.owner_id,'EXECUTION_OR_ACCOUNTING_UNRESOLVED',q.reference_state='UNKNOWN'
from enterprise_ai_gateway_resource_requirement q where q.owner_type in ('REQUEST','ATTEMPT')
union all
select q.model_id,q.revision,'QUEUED',q.operation_id::text,'PACKAGE_REQUEST_PENDING',false
from enterprise_ai_package_request q where q.state='PENDING'
union all
select b.model_id,b.revision,'RESOURCE',b.environment_id||':'||b.resource_id||':'||b.incarnation,
    'RESOURCE_NOT_DELETED',r.state='DELETING'
from enterprise_ai_resource_route b join enterprise_ai_deployment_resource r using(environment_id,resource_id,incarnation)
where r.state<>'DELETED'
union all
select (route->>'modelId')::bigint,(route->>'revision')::bigint,'DESIRED_RELEASE',d.release_id::text,'DESIRED_DEPLOYMENT_RETAINS_MAPPING',false
from enterprise_ai_deployment_desired d join enterprise_ai_deployment_release r on r.id=d.release_id
cross join lateral jsonb_array_elements(coalesce(r.manifest->'routes','[]'::jsonb)) route
union all
select o.target_id,v.revision,'OPERATION',o.id::text,'CHECK_OR_ACTIVATION_PENDING',o.state='UNKNOWN' or o.cleanup_state in ('UNKNOWN','FAILED')
from enterprise_ai_operation o cross join lateral (values(o.desired_revision),(o.previous_revision)) v(revision)
where o.target_type='MODEL' and o.kind in ('MODEL_CHECK','MODEL_ACTIVATE') and v.revision is not null
    and (o.state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED') or o.cleanup_state in ('PENDING','RUNNING','UNKNOWN','FAILED'));

create unique index enterprise_ai_operation_one_revision_retirement on enterprise_ai_operation(target_id,desired_revision)
    where kind='REVISION_RETIRE' and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED');

create function enterprise_ai_revision_require_available(model bigint,mapping bigint) returns void language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if model is null or mapping is null then raise exception 'mapping identity is unavailable'; end if;
    if not exists(select 1 from enterprise_ai_model_revision where model_id=model and revision=mapping and retired_at is null)
        or exists(select 1 from enterprise_ai_operation where kind='REVISION_RETIRE' and target_id=model and desired_revision=mapping
            and state in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')) then
        raise exception 'retired or retiring mapping cannot receive new ownership';
    end if;
end $$;

create function enterprise_ai_revision_admission_guard() returns trigger language plpgsql as $$
declare model bigint; mapping bigint; content jsonb; route jsonb;
begin
    if tg_table_name='enterprise_ai_model' then
        if new.active_revision is null or (tg_op='UPDATE' and new.active_revision is not distinct from old.active_revision
            and not (new.enabled and not old.enabled)) then return new; end if;
        model:=new.id; mapping:=new.active_revision;
    elsif tg_table_name='enterprise_ai_generation' then
        if new.state='CLOSED' then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_binding' then
        if new.state not in ('PENDING','ACTIVE') then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_request' then
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_attempt' then
        if tg_op='UPDATE' and ((new.dispatch_state='REJECTED' and new.accounting_state='RELEASED')
            or (new.dispatch_state in ('SUCCEEDED','FAILED','CANCELLED') and new.accounting_state='SETTLED')) then return new; end if;
        model:=new.model_id; mapping:=new.model_revision;
    elsif tg_table_name='enterprise_ai_package_request' then
        if new.state='SETTLED' then return new; end if;
        model:=new.model_id; mapping:=new.revision;
    elsif tg_table_name='enterprise_ai_resource_route' then
        model:=new.model_id; mapping:=new.revision;
    elsif tg_table_name='enterprise_ai_operation' then
        if new.target_type<>'MODEL' or new.kind not in ('MODEL_CHECK','MODEL_ACTIVATE')
            or (new.state not in ('ACCEPTED','RUNNING','UNKNOWN','RECOVERY_REQUIRED')
                and new.cleanup_state not in ('PENDING','RUNNING','UNKNOWN','FAILED')) then return new; end if;
        if new.desired_revision is not null then
            perform enterprise_ai_revision_require_available(new.target_id,new.desired_revision);
        end if;
        if new.previous_revision is not null and new.previous_revision is distinct from new.desired_revision then
            perform enterprise_ai_revision_require_available(new.target_id,new.previous_revision);
        end if;
        return new;
    else
        if tg_table_name='enterprise_ai_deployment_release' then content:=new.manifest;
        elsif tg_table_name='enterprise_ai_serving_member' then
            if new.state in ('DRAINING','REMOVED') then return new; end if;
            select manifest into content from enterprise_ai_deployment_release where id=new.release_id;
        else select manifest into content from enterprise_ai_deployment_release where id=new.release_id;
        end if;
        for route in select * from jsonb_array_elements(coalesce(content->'routes','[]'::jsonb)) loop
            perform enterprise_ai_revision_require_available((route->>'modelId')::bigint,(route->>'revision')::bigint);
        end loop;
        return new;
    end if;
    perform enterprise_ai_revision_require_available(model,mapping); return new;
end $$;

-- Sort before existing per-environment guards, so ordinary admission follows root/control/environment order.
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_model for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_generation for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_binding for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert on enterprise_ai_request for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_attempt for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_package_request for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert on enterprise_ai_resource_route for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_operation for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_deployment_release for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_deployment_desired for each row execute function enterprise_ai_revision_admission_guard();
create trigger enterprise_ai_00_revision_admission before insert or update on enterprise_ai_serving_member for each row execute function enterprise_ai_revision_admission_guard();

create function enterprise_ai_revision_retirement_guard() returns trigger language plpgsql as $$
begin
    if old.retired_at is not null or new.retired_at is null then return new; end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if exists(select 1 from enterprise_ai_model where id=new.model_id and active_revision=new.revision)
        or exists(select 1 from enterprise_ai_revision_retirement_dependency where model_id=new.model_id and revision=new.revision) then
        raise exception 'mapping retirement requires cleared active pointer and authoritative dependency completion';
    end if;
    return new;
end $$;
create trigger enterprise_ai_00_revision_retirement before update on enterprise_ai_model_revision
    for each row execute function enterprise_ai_revision_retirement_guard();

-- A historical invalid retirement cannot be silently converted to a valid one by installing this migration.
do $$ begin
    if exists(select 1 from enterprise_ai_model_revision r where r.retired_at is not null
        and (exists(select 1 from enterprise_ai_model m where m.id=r.model_id and m.active_revision=r.revision)
            or exists(select 1 from enterprise_ai_revision_retirement_dependency d where d.model_id=r.model_id and d.revision=r.revision))) then
        raise exception 'existing retired mappings have unresolved ownership';
    end if;
end $$;
