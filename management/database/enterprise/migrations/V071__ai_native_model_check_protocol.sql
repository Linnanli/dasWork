-- The real Main/client/app-server diagnostic uses /responses. Preserve existing CHAT intents
-- exactly as issued, while requiring each later intent to choose and freeze its own route.
alter table enterprise_ai_native_model_check_intent
    add column diagnostic_protocol varchar(16) not null default 'CHAT';
alter table enterprise_ai_native_model_check_intent
    add constraint enterprise_ai_native_model_check_protocol
    check (diagnostic_protocol in ('CHAT','RESPONSES'));
alter table enterprise_ai_native_model_check_intent
    alter column diagnostic_protocol drop default;

create function enterprise_ai_native_model_check_protocol_insert_guard() returns trigger language plpgsql as $$
begin
    if new.diagnostic_protocol<>'RESPONSES' then
        raise exception 'new native diagnostic checks require the Responses route';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_check_protocol_insert_guard
    before insert on enterprise_ai_native_model_check_intent
    for each row execute function enterprise_ai_native_model_check_protocol_insert_guard();
