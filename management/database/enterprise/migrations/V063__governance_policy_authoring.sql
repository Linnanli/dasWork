-- A08 draft/validation/preview/publication facts. No qualification source or execution permission is synthesized.
create table enterprise_governance_policy (
    id uuid primary key, instance_id smallint not null default 1 references enterprise_instance(id) check(instance_id=1),
    name varchar(100) not null check(length(btrim(name))>0), description varchar(1000) not null,
    scope jsonb not null check(jsonb_typeof(scope)='object'), content jsonb not null check(jsonb_typeof(content)='object'),
    version bigint not null default 1 check(version>0), current_revision bigint check(current_revision>0),
    updated_at timestamptz not null default clock_timestamp()
);
create table enterprise_governance_validation (
    id uuid primary key, policy_id uuid not null references enterprise_governance_policy(id),
    draft_version bigint not null check(draft_version>0), draft_snapshot jsonb not null,
    draft_digest varchar(64) not null check(draft_digest ~ '^[0-9a-f]{64}$'),
    document jsonb, document_digest varchar(64) check(document_digest ~ '^[0-9a-f]{64}$'),
    issues jsonb not null check(jsonb_typeof(issues)='array'), samples jsonb not null check(jsonb_typeof(samples)='array'),
    blocked_reasons jsonb not null check(jsonb_typeof(blocked_reasons)='array'),
    source_digest varchar(64) not null check(source_digest ~ '^[0-9a-f]{64}$'),
    control_version bigint not null, organization_version bigint not null,
    actor_id bigint not null references sys_user(user_id), auth_version bigint not null,
    checked_at timestamptz not null default clock_timestamp(),
    check((document is null)=(document_digest is null)), unique(id,policy_id)
);
create table enterprise_governance_preview (
    id uuid primary key, policy_id uuid not null, validation_id uuid not null,
    payload jsonb not null check(jsonb_typeof(payload)='object'),
    source_digest varchar(64) not null check(source_digest ~ '^[0-9a-f]{64}$'),
    control_version bigint not null, organization_version bigint not null,
    actor_id bigint not null references sys_user(user_id), auth_version bigint not null,
    expires_at timestamptz not null, created_at timestamptz not null default clock_timestamp(),
    foreign key(validation_id,policy_id) references enterprise_governance_validation(id,policy_id), unique(id,policy_id)
);
create table enterprise_governance_published (
    policy_id uuid not null references enterprise_governance_policy(id), revision bigint not null check(revision>0),
    draft_version bigint not null, draft_snapshot jsonb not null, document jsonb not null check(jsonb_typeof(document)='object'),
    digest varchar(64) not null check(digest ~ '^[0-9a-f]{64}$'),
    validation_id uuid not null unique, preview_id uuid not null unique,
    actor_id bigint not null references sys_user(user_id), auth_version bigint not null,
    published_at timestamptz not null default clock_timestamp(), primary key(policy_id,revision),
    foreign key(validation_id,policy_id) references enterprise_governance_validation(id,policy_id),
    foreign key(preview_id,policy_id) references enterprise_governance_preview(id,policy_id)
);
alter table enterprise_governance_policy add foreign key(id,current_revision) references enterprise_governance_published(policy_id,revision);

create function enterprise_governance_retained_guard() returns trigger language plpgsql as $$
begin
    if tg_op<>'INSERT' then raise exception 'immutable governance evidence'; end if;
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'governance requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    return new;
end $$;
create trigger enterprise_governance_validation_retained before insert or update or delete on enterprise_governance_validation for each row execute function enterprise_governance_retained_guard();
create trigger enterprise_governance_preview_retained before insert or update or delete on enterprise_governance_preview for each row execute function enterprise_governance_retained_guard();
create trigger enterprise_governance_published_retained before insert or update or delete on enterprise_governance_published for each row execute function enterprise_governance_retained_guard();

create function enterprise_governance_policy_guard() returns trigger language plpgsql as $$
begin
    if current_setting('transaction_isolation')<>'read committed' then raise exception 'governance requires READ COMMITTED'; end if;
    perform id from enterprise_instance where id=1 for update;
    if tg_op='DELETE' then raise exception 'retained governance policy'; end if;
    if tg_op='INSERT' then
        if new.version<>1 or new.current_revision is not null then raise exception 'invalid initial governance draft'; end if;
    else
        if (new.id,new.instance_id) is distinct from (old.id,old.instance_id) then raise exception 'immutable governance identity'; end if;
        if new.current_revision is distinct from old.current_revision then
            if (new.name,new.description,new.scope,new.content,new.version) is distinct from (old.name,old.description,old.scope,old.content,old.version)
                or new.current_revision is null or new.current_revision<>coalesce(old.current_revision,0)+1
                or not exists(select 1 from enterprise_governance_published p where p.policy_id=old.id and p.revision=new.current_revision and p.draft_version=old.version)
                then raise exception 'invalid governance publication pointer'; end if;
        elsif new.version<>old.version+1 then raise exception 'governance draft version must advance'; end if;
    end if;
    new.updated_at:=clock_timestamp(); return new;
end $$;
create trigger enterprise_governance_policy_guard before insert or update or delete on enterprise_governance_policy for each row execute function enterprise_governance_policy_guard();

create function enterprise_governance_publish_guard() returns trigger language plpgsql as $$
declare p enterprise_governance_policy%rowtype; v enterprise_governance_validation%rowtype; preview enterprise_governance_preview%rowtype;
    snapshot jsonb; control enterprise_ai_control_state%rowtype;
begin
    perform id from enterprise_instance where id=1 for update;
    select * into p from enterprise_governance_policy where id=new.policy_id for update;
    select * into v from enterprise_governance_validation where id=new.validation_id;
    select * into preview from enterprise_governance_preview where id=new.preview_id;
    select * into control from enterprise_ai_control_state where instance_id=1 for update;
    snapshot:=jsonb_build_object('name',p.name,'description',p.description,'scope',p.scope,'content',p.content);
    if p.id is null or v.id is null or preview.id is null or control.instance_id is null
        or new.revision<>coalesce(p.current_revision,0)+1 or new.draft_version<>p.version
        or v.policy_id<>p.id or v.draft_version<>p.version or v.draft_snapshot is distinct from snapshot
        or v.issues<>'[]'::jsonb or v.blocked_reasons<>'[]'::jsonb or jsonb_array_length(v.samples)<2
        or exists(select 1 from jsonb_array_elements(v.samples) s where s->'passed' is distinct from 'true'::jsonb)
        or new.draft_snapshot is distinct from snapshot or new.document is distinct from v.document or new.digest is distinct from v.document_digest
        or (new.document->>'policyId') is distinct from p.id::text or (new.document->>'revision') is distinct from new.revision::text
        or (new.document->>'enterpriseId') is distinct from (select public_id::text from enterprise_ai_desktop_identity where instance_id=1)
        or preview.policy_id<>p.id or preview.validation_id<>v.id or preview.source_digest<>v.source_digest
        or preview.payload->'blockedReasons' is distinct from '[]'::jsonb
        or preview.expires_at<=clock_timestamp() or preview.expires_at>preview.created_at+interval '300 seconds'
        or preview.control_version<>control.version or v.control_version<>control.version
        or preview.organization_version<>(select organization_version from enterprise_instance where id=1)
        or v.organization_version<>preview.organization_version
        or preview.actor_id<>new.actor_id or preview.auth_version<>new.auth_version
        or not exists(select 1 from sys_user u join sys_user_role ur using(user_id) join sys_role r using(role_id)
            where u.user_id=new.actor_id and u.auth_version=new.auth_version and u.account_status='ACTIVE' and u.credential_kind is null
                and u.del_flag='0' and r.role_key='ENTERPRISE_ADMIN' and r.del_flag='0' and r.status='0')
        then raise exception 'governance publication is stale, invalid or unqualified'; end if;
    new.published_at:=clock_timestamp(); return new;
end $$;
create trigger enterprise_governance_publish_guard before insert on enterprise_governance_published for each row execute function enterprise_governance_publish_guard();
alter table enterprise_ai_control_outbox drop constraint enterprise_ai_control_outbox_event_type_check;
alter table enterprise_ai_control_outbox add constraint enterprise_ai_control_outbox_event_type_check check
    (event_type in ('GRANT_CHANGED','DEFAULT_CHANGED','MODEL_DISABLED','PROVIDER_DISABLED','ORGANIZATION_CHANGED','CATALOG_CHANGED','BILLING_MODEL_PAUSED','GOVERNANCE_POLICY_PUBLISHED'));
create index enterprise_governance_validation_policy on enterprise_governance_validation(policy_id,checked_at desc);
create index enterprise_governance_published_time on enterprise_governance_published(published_at desc);
