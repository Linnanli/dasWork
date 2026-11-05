-- A qualification-only D01 publication has no new control event. Claim its initial pass once too.
alter table enterprise_ai_native_permission_batch
    add column previous_batch_id uuid references enterprise_ai_native_permission_batch(id),
    add column session_sync_claimed_at timestamptz;

-- Carry forward already-claimed V052 passes; an upgrade must not retry their failures.
drop trigger enterprise_ai_native_permission_batch_guard on enterprise_ai_native_permission_batch;
drop trigger enterprise_ai_native_permission_eligibility_guard on enterprise_ai_native_permission_batch;
update enterprise_ai_native_permission_batch b set session_sync_claimed_at=prior.claimed_at
    from (select session_sync_batch_id,min(session_sync_claimed_at) claimed_at from enterprise_ai_control_outbox
        where session_sync_batch_id is not null group by session_sync_batch_id) prior
    where b.id=prior.session_sync_batch_id;

create or replace function enterprise_ai_native_permission_batch_guard() returns trigger language plpgsql as $function$
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_op='UPDATE' then
        if old.session_sync_claimed_at is null and new.session_sync_claimed_at is not null
            and new.session_sync_claimed_at>=transaction_timestamp() and new.session_sync_claimed_at<=clock_timestamp()
            and (to_jsonb(new)-'session_sync_claimed_at')=(to_jsonb(old)-'session_sync_claimed_at')
            and exists(select 1 from enterprise_ai_native_permission_head where instance_id=1 and batch_id=old.id)
            and enterprise_ai_native_permission_batch_current(old.id) then return new; end if;
        raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED';
    end if;
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_CALCULATION_RETAINED'; end if;
    if new.session_sync_claimed_at is not null then raise exception 'NATIVE_PERMISSION_INITIAL_CLAIM_INVALID'; end if;
    if not exists(select 1 from enterprise_ai_control_state c join enterprise_instance i on i.id=c.instance_id
        where c.instance_id=1 and (new.control_version,new.policy_epoch,new.organization_version)
            =(c.version,c.policy_epoch,c.organization_version) and c.organization_version=i.organization_version)
    then raise exception 'NATIVE_PERMISSION_SOURCE_STALE'; end if;
    -- PG owns the predecessor while holding the publication lock; callers cannot choose its history.
    new.previous_batch_id=(select batch_id from enterprise_ai_native_permission_head where instance_id=1);
    new.calculated_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_permission_batch_guard before insert or update or delete
    on enterprise_ai_native_permission_batch for each row execute function enterprise_ai_native_permission_batch_guard();
-- The batch guard permits only the one-time claim UPDATE, freezing every eligibility fact.
-- Keep V035's original insertion validation without revalidating historical model eligibility.
create trigger enterprise_ai_native_permission_eligibility_guard before insert or delete
    on enterprise_ai_native_permission_batch for each row execute function enterprise_ai_native_permission_eligibility_guard();

-- A claim UPDATE changes xmin. V031's same-transaction creation checks must not
-- mistake a claimed historical batch for a newly inserted, still-open batch.
create function enterprise_ai_native_permission_claimed_seal() returns trigger language plpgsql as $function$
begin
    if exists(select 1 from enterprise_ai_native_permission_batch where id=new.batch_id and session_sync_claimed_at is not null)
    then raise exception 'NATIVE_PERMISSION_BATCH_SEALED'; end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_scope_claimed_seal before insert
    on enterprise_ai_native_permission_scope for each row execute function enterprise_ai_native_permission_claimed_seal();
create trigger enterprise_ai_native_permission_head_claimed_seal before insert or update
    on enterprise_ai_native_permission_head for each row execute function enterprise_ai_native_permission_claimed_seal();

comment on column enterprise_ai_native_permission_batch.session_sync_claimed_at is
    'One initial pass per D01 head, including qualification-only changes; never native effectiveness or retry permission.';
