-- Retain the actual read process separately from the permanent original writer.
-- Legacy unbound readbacks remain historical and never become process evidence.
alter table enterprise_ai_native_permission_team_write add column reader_process_id uuid;
alter table enterprise_ai_native_permission_team_write add constraint enterprise_ai_native_permission_reader_state
    check(reader_process_id is null or read_state in ('MATCHED','MISMATCH'));

create function enterprise_ai_native_permission_team_reader_guard() returns trigger language plpgsql as $function$
begin
    if tg_op='INSERT' then
        if new.reader_process_id is not null then raise exception 'NATIVE_PERMISSION_READER_NOT_ALLOWED'; end if;
    elsif new.reader_process_id is distinct from old.reader_process_id then
        if old.worker_token is null or old.worker_until<=clock_timestamp()
            or old.send_state in ('OBSERVED_ONLY','SUPERSEDED')
            or new.checked_at is not distinct from old.checked_at
            or new.reader_process_id is not null and new.last_observation is null
        then raise exception 'NATIVE_PERMISSION_READER_NOT_ALLOWED'; end if;
    end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_team_reader_guard before insert or update
    on enterprise_ai_native_permission_team_write for each row execute function enterprise_ai_native_permission_team_reader_guard();
comment on column enterprise_ai_native_permission_team_write.reader_process_id is
    'Exact live process that returned this native management readback; separate from sender ACK and never cache/fleet effectiveness or issue/adoption authority.';
