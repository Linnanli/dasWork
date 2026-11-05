-- A tracked sender is pinned before POST. An old process/result is never replaced by a new worker identity.
alter table enterprise_ai_native_permission_team_write add column sender_process_id uuid;
alter table enterprise_ai_native_permission_team_write add constraint enterprise_ai_native_permission_sender_process_state
    check(sender_process_id is null or send_state='SEND_CLAIMED');

create function enterprise_ai_native_permission_team_process_guard() returns trigger language plpgsql as $function$
begin
    if tg_op='INSERT' then
        if new.sender_process_id is not null then raise exception 'NATIVE_PERMISSION_TEAM_PROCESS_NOT_ALLOWED'; end if;
    elsif old.send_state='NOT_STARTED' and new.send_state='SEND_CLAIMED' then
        if old.sender_process_id is not null or new.sender_process_id is null then
            raise exception 'NATIVE_PERMISSION_TEAM_PROCESS_REQUIRED';
        end if;
    elsif new.sender_process_id is distinct from old.sender_process_id then
        raise exception 'NATIVE_PERMISSION_TEAM_PROCESS_RETAINED';
    end if;
    return new;
end $function$;
create trigger enterprise_ai_native_permission_team_process_guard before insert or update
    on enterprise_ai_native_permission_team_write for each row execute function enterprise_ai_native_permission_team_process_guard();
comment on column enterprise_ai_native_permission_team_write.sender_process_id is
    'Original native process for tracked Team write receipts; null legacy UNKNOWN is not recoverable by a replacement process.';
