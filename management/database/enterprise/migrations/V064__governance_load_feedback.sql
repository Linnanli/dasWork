-- Latest bounded Main metadata, not an event/body history or independent process qualification.
create table enterprise_governance_load_report (
    execution_instance_id uuid primary key references enterprise_ai_execution_instance(id),
    session_ref uuid not null references enterprise_ai_desktop_session(ref), actor_id bigint not null references sys_user(user_id),
    auth_version bigint not null check(auth_version>0), sequence bigint not null check(sequence>0),
    report_hash varchar(64) not null check(report_hash ~ '^[a-f0-9]{64}$'),
    report jsonb not null check(jsonb_typeof(report)='object' and octet_length(report::text)<=300000),
    receipt jsonb not null check(jsonb_typeof(receipt)='object' and octet_length(receipt::text)<=2048),
    received_at timestamptz not null
);
create function enterprise_governance_load_guard() returns trigger language plpgsql as $$
declare origin enterprise_ai_desktop_session%rowtype; identity enterprise_ai_execution_instance%rowtype;
begin
    if tg_op='DELETE' then raise exception 'governance feedback requires explicit retention handling'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'governance feedback requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    if tg_op='UPDATE' and ((new.execution_instance_id,new.session_ref,new.actor_id,new.auth_version) is distinct from
        (old.execution_instance_id,old.session_ref,old.actor_id,old.auth_version) or new.sequence<=old.sequence or new.received_at<old.received_at)
        then raise exception 'governance feedback owner is immutable and sequence must advance'; end if;
    select * into origin from enterprise_ai_desktop_session where ref=new.session_ref for update;
    select * into identity from enterprise_ai_execution_instance where id=new.execution_instance_id;
    if origin.ref is null or identity.id is null or identity.session_ref<>origin.ref or origin.actor_id<>new.actor_id or origin.auth_version<>new.auth_version
        or origin.purpose<>'NORMAL' or origin.revoked_at is not null or origin.expires_at<=clock_timestamp() or identity.expires_at<=clock_timestamp()
        or not exists(select 1 from sys_user where user_id=new.actor_id and auth_version=new.auth_version and account_status='ACTIVE' and credential_kind is null and del_flag='0')
        or new.report->>'schemaVersion' is distinct from '1' or new.report->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or new.report->>'sequence' is distinct from new.sequence::text or new.receipt->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or new.receipt->>'sequence' is distinct from new.sequence::text or new.receipt->>'reportHash' is distinct from new.report_hash
        or new.receipt->>'source' is distinct from 'TRUSTED_MAIN_V1' or (new.receipt->>'receivedAt')::timestamptz is distinct from new.received_at
        or new.received_at>clock_timestamp() or new.received_at<identity.registered_at
        then raise exception 'governance feedback does not match its current original Main identity'; end if;
    return new;
end $$;
create trigger enterprise_governance_load_guard before insert or update or delete on enterprise_governance_load_report
    for each row execute function enterprise_governance_load_guard();
create index enterprise_governance_load_received on enterprise_governance_load_report(received_at desc,execution_instance_id);
