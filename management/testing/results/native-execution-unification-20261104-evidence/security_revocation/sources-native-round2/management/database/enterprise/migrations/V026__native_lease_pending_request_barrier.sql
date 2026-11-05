-- Renewal changes the dispatch sequence. Retain unsent request ownership until
-- its single send claim or terminal/expired state; sent requests may finish late.
create index enterprise_ai_native_request_hold_pending_lease on enterprise_ai_native_request_hold(lease_id,expires_at)
    where state in ('HELD','CONFIRMED');

create function enterprise_ai_binding_lease_has_pending_request(lease uuid) returns boolean language sql as $function$
    select exists(select 1 from enterprise_ai_native_request_hold h
        where h.lease_id=lease and h.state in ('HELD','CONFIRMED') and h.expires_at>clock_timestamp())
$function$;

create function enterprise_ai_binding_lease_pending_request_guard() returns trigger language plpgsql as $function$
begin
    -- Same order as request insertion, confirmation and send claim, including SQL writers.
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if old.state='LIVE' and new.state='LIVE' and new.sequence<>old.sequence
        and enterprise_ai_binding_lease_has_pending_request(old.id)
    then raise exception 'BINDING_LEASE_REQUEST_PENDING'; end if;
    return new;
end $function$;

create trigger enterprise_ai_binding_lease_pending_request_guard before update on enterprise_ai_binding_lease
    for each row execute function enterprise_ai_binding_lease_pending_request_guard();
