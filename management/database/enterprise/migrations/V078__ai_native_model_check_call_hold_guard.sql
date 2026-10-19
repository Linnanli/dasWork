-- Every new diagnostic call claim must match an original request observed by the authenticated gateway.
-- The hold remains metadata only; an independent Main confirmation is still required by the caller.
create function enterprise_ai_native_model_check_call_hold_guard() returns trigger language plpgsql as $$
declare observed uuid;
        instant timestamptz;
begin
    if tg_op<>'INSERT' then return new; end if;
    if current_setting('transaction_isolation')<>'read committed' then
        raise exception 'native diagnostic call requires READ COMMITTED';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    instant:=clock_timestamp();
    select h.id into observed
    from enterprise_ai_native_model_check_request_hold h
    join enterprise_ai_gateway_service_identity g
        on g.id=h.service_id and g.gateway_id=h.gateway_id
    where h.logical_request_id=new.logical_request_id
        and h.operation_id=new.operation_id
        and h.authenticated_key_fingerprint=new.authenticated_key_fingerprint
        and h.native_thread_id=new.native_thread_id
        and h.native_turn_id=new.native_turn_id
        and h.request_digest=new.request_digest
        and h.observed_at<=instant and h.expires_at>instant
        and g.state='LIVE'
    for share of g;
    if observed is null then
        raise exception 'native diagnostic call requires matching live gateway observation';
    end if;
    return new;
end $$;

-- The Responses and pinned-suite guards run first; the original call budget/operation guard runs after this.
create trigger c_enterprise_ai_native_model_check_call_hold_guard
    before insert on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_model_check_call_hold_guard();
