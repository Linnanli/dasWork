-- One initial pass per committed control event. These markers never mean native adoption.
-- Keep the existing outbox state and calculation/adoption evidence separate.
alter table enterprise_ai_control_outbox
    add column session_sync_batch_id uuid references enterprise_ai_native_permission_batch(id),
    add column session_sync_claimed_at timestamptz,
    add constraint enterprise_ai_control_session_sync_claim_pair
        check ((session_sync_batch_id is null)=(session_sync_claimed_at is null));
create index enterprise_ai_control_session_sync_pending on enterprise_ai_control_outbox(control_version,id)
    where session_sync_batch_id is null;
create index enterprise_ai_control_session_sync_claimed on enterprise_ai_control_outbox(session_sync_batch_id,session_sync_claimed_at)
    where session_sync_batch_id is not null;

create function enterprise_ai_control_session_sync_guard() returns trigger language plpgsql as $function$
begin
    if tg_op='DELETE' then
        if old.session_sync_batch_id is not null then raise exception 'Session authorization first-attempt evidence must be retained'; end if;
        return old;
    end if;
    if tg_op='INSERT' then
        if new.session_sync_batch_id is not null or new.session_sync_claimed_at is not null then
            raise exception 'Session authorization event must start without an initial claim';
        end if;
        return new;
    end if;
    if (new.id,new.event_type,new.target_type,new.target_id,new.aggregate_version,new.control_version,
        new.policy_epoch,new.organization_version,new.created_at) is distinct from
        (old.id,old.event_type,old.target_type,old.target_id,old.aggregate_version,old.control_version,
        old.policy_epoch,old.organization_version,old.created_at) then
        raise exception 'Session authorization originating event is immutable';
    end if;
    if (new.session_sync_batch_id,new.session_sync_claimed_at) is not distinct from
        (old.session_sync_batch_id,old.session_sync_claimed_at) then return new; end if;
    perform id from enterprise_instance where id=1 for update;
    if old.session_sync_batch_id is not null or new.session_sync_batch_id is null or new.session_sync_claimed_at is null
        or new.session_sync_claimed_at<transaction_timestamp() or new.session_sync_claimed_at>clock_timestamp()
        or not exists(select 1 from enterprise_ai_native_permission_head h
            join enterprise_ai_native_permission_batch b on b.id=h.batch_id
            join enterprise_ai_native_permission_calculation c on c.event_id=new.id
            where h.instance_id=1 and b.id=new.session_sync_batch_id
                and enterprise_ai_native_permission_batch_current(b.id)
                and new.control_version<=b.control_version and new.policy_epoch<=b.policy_epoch
                and new.organization_version<=b.organization_version) then
        raise exception 'Session authorization initial claim requires a calculated event and current D01 source';
    end if;
    return new;
end $function$;
create trigger enterprise_ai_control_session_sync_guard before insert or update or delete on enterprise_ai_control_outbox
    for each row execute function enterprise_ai_control_session_sync_guard();

comment on column enterprise_ai_control_outbox.session_sync_batch_id is
    'Initial session-Key synchronization pass claimed once; failures/crashes require administrator reconciliation, never timer retry or native-effectiveness acknowledgement.';
