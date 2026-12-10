\set ON_ERROR_STOP on
begin;
-- Re-validate final SQL definitions with body checking enabled. The baseline creates
-- mutually dependent final functions without retaining superseded definitions.
set local check_function_bodies = true;
do $$
declare item record; definition text;
begin
    for item in select p.oid from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname like 'enterprise_ai_%' loop
        select pg_get_functiondef(item.oid) into definition;
        execute definition;
    end loop;
    if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
              where n.nspname='public' and c.relname ~ '^enterprise_ai_(request$|attempt($|_)|task_attempt_call$|billing_|budget_account$|ledger_|body_|acceptance_|deployment_|package_|resource_|secret_|provider_secret_|serving_|price_item$)') then
        raise exception 'Retired AI tables or views remain in the native baseline';
    end if;
    if exists(select 1 from information_schema.columns where table_schema='public'
              and ((table_name='enterprise_ai_model' and column_name='active_release_id')
                or (table_name='enterprise_ai_operation' and column_name='release_id')
                or (table_name='enterprise_ai_model_revision' and column_name='credential_version'))) then
        raise exception 'Retired package or credential columns remain';
    end if;
    if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public' and p.prosrc ~ '(enterprise_ai_(request([^a-z_]|$)|attempt([^a-z_]|$)|billing_|ledger_|body_|deployment_|package_|resource_|secret_|provider_secret_|serving_)|active_release_id|LEGACY_JAVA|PRICE_V1)') then
        raise exception 'Final functions reference retired AI contracts';
    end if;
    if not exists(select 1 from pg_constraint where conrelid='enterprise_ai_model'::regclass
                  and confrelid='enterprise_ai_native_model_revision'::regclass and contype='f')
       or not exists(select 1 from pg_constraint where conrelid='enterprise_ai_provider'::regclass
                  and confrelid='enterprise_ai_native_provider_credential'::regclass and contype='f') then
        raise exception 'Native active model or provider credential authority is missing';
    end if;
    if exists(select 1 from enterprise_ai_task) or exists(select 1 from enterprise_ai_generation)
       or exists(select 1 from enterprise_ai_operation) or exists(select 1 from enterprise_ai_native_credential)
       or exists(select 1 from enterprise_ai_native_request_hold) or exists(select 1 from enterprise_ai_gateway_service_identity)
       or exists(select 1 from enterprise_ai_native_subject) then
        raise exception 'Fresh baseline must not grant execution, service, credential or budget authority';
    end if;
end;
$$;
insert into sys_user (user_id,user_name,nick_name,job_number)
values (900810001,'schema-probe-one','Schema Probe','PROBE-001'),
       (900810002,'schema-probe-two','Schema Probe','PROBE-002');
insert into sys_dept (dept_id,dept_code,dept_name) values (900810001,'SCHEMA-PROBE','Schema Probe');
insert into sys_user_role(user_id,role_id) values (900810001,1761300000000001003);
do $$
declare rejected boolean;
begin
    rejected := false;
    begin
        insert into sys_user (user_id,user_name,nick_name) values (900810003,'SCHEMA-PROBE-ONE','Probe');
    exception when unique_violation then rejected := true;
    end;
    if not rejected then raise exception 'Case-insensitive account uniqueness failed'; end if;

    rejected := false;
    begin
        update sys_user set job_number='PROBE-001' where user_id=900810002;
    exception when unique_violation then rejected := true;
    end;
    if not rejected then raise exception 'Job-number uniqueness failed'; end if;

    rejected := false;
    begin
        update sys_user set user_name='renamed-probe' where user_id=900810001;
    exception when raise_exception then rejected := true;
    end;
    if not rejected then raise exception 'Immutable login enforcement failed'; end if;

    rejected := false;
    begin
        update sys_dept set dept_code='RENAMED-PROBE' where dept_id=900810001;
    exception when raise_exception then rejected := true;
    end;
    if not rejected then raise exception 'Immutable department code enforcement failed'; end if;

    rejected := false;
    begin
        insert into sys_user_role(user_id,role_id) values (900810001,1761300000000001002);
    exception when unique_violation then rejected := true;
    end;
    if not rejected then raise exception 'Single business role enforcement failed'; end if;

    rejected := false;
    begin
        update sys_user set account_status='UNKNOWN' where user_id=900810001;
    exception when check_violation then rejected := true;
    end;
    if not rejected then raise exception 'Account-state constraint failed'; end if;
end;
$$;
rollback;
