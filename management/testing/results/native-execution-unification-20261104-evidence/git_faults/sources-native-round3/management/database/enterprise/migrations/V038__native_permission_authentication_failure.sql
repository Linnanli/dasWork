-- Retained diagnostic facts only. They neither grant execution authority nor change V037 evidence.
create table enterprise_ai_native_permission_authentication_failure (
    attempt_id uuid primary key references enterprise_ai_native_permission_authentication(id),
    phase varchar(32) not null check(phase in ('AUTH_OBJECT_READ','AUTH_OBJECT_MATCH','INGRESS_SOURCE_READ','SOURCE_COMMIT')),
    native_observed_at timestamptz,
    recorded_at timestamptz not null default clock_timestamp()
);

create function enterprise_ai_native_permission_authentication_failure_guard() returns trigger language plpgsql as $function$
begin
    if tg_op<>'INSERT' then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_FAILURE_RETAINED'; end if;
    if not exists(select 1 from enterprise_ai_native_permission_authentication a
        where a.id=new.attempt_id and a.state='UNKNOWN')
    then raise exception 'NATIVE_PERMISSION_AUTHENTICATION_FAILURE_REQUIRES_UNKNOWN'; end if;
    new.recorded_at=clock_timestamp();return new;
end $function$;
create trigger enterprise_ai_native_permission_authentication_failure_guard before insert or update or delete
    on enterprise_ai_native_permission_authentication_failure for each row execute function enterprise_ai_native_permission_authentication_failure_guard();
comment on table enterprise_ai_native_permission_authentication_failure is
    'Fixed failure stage and optional original native observation time. Historical failures are not current status or native effectiveness; no remote body or secret is retained.';
