-- Native V1 is opt-in per record. Historical contracts, money rows and migration checksums are retained.
alter table enterprise_ai_operation add column execution_backend varchar(24) not null default 'LEGACY_PACKAGE'
    check(execution_backend in ('LEGACY_PACKAGE','LITELLM_DB_API'));
alter table enterprise_ai_price_revision add column cost_source varchar(24) not null default 'LEGACY_JAVA'
    check(cost_source in ('LEGACY_JAVA','LITELLM_NATIVE'));
alter table enterprise_ai_price_revision add constraint enterprise_ai_native_price_currency
    check(cost_source<>'LITELLM_NATIVE' or currency='CNY');

create table enterprise_ai_native_subject (
    id uuid primary key,
    instance_id smallint not null default 1 references enterprise_instance(id),
    subject_type varchar(16) not null check(subject_type in ('ORGANIZATION','DEPARTMENT','USER')),
    subject_id bigint not null check(subject_id>0),
    native_id varchar(128) not null unique check(native_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    organization_id varchar(128) not null,
    budget_id varchar(128) unique check(budget_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    team_id varchar(128) unique check(team_id ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$'),
    initial_limit numeric(38,18) check(initial_limit>0),
    initial_reset_at timestamptz not null,
    state varchar(16) not null default 'PLANNED' check(state in ('PLANNED','VERIFIED')),
    version bigint not null default 1 check(version>0),
    verified_at timestamptz,
    created_at timestamptz not null default clock_timestamp(),
    unique(instance_id,subject_type,subject_id),
    foreign key(organization_id) references enterprise_ai_native_subject(native_id) deferrable initially deferred,
    check((subject_type='USER')=(budget_id is null)),
    check((subject_type='DEPARTMENT')=(team_id is not null)),
    check(subject_type<>'ORGANIZATION' or (subject_id=1 and native_id=organization_id and initial_limit is not null)),
    check(subject_type<>'USER' or initial_limit is null),
    check((state='VERIFIED')=(verified_at is not null)),
    check(initial_reset_at>created_at),
    check(initial_reset_at=(date_trunc('month',created_at at time zone 'Asia/Shanghai')+interval '1 month') at time zone 'Asia/Shanghai')
);

-- Contains no secret or native response body. Each unique step owns one irreversible send claim.
create table enterprise_ai_native_write (
    id uuid primary key,
    subject_ref uuid not null references enterprise_ai_native_subject(id),
    action varchar(24) not null check(action in ('CREATE_BUDGET','CREATE_ENTITY','CREATE_TEAM')),
    state varchar(16) not null default 'NOT_STARTED' check(state in ('NOT_STARTED','SEND_CLAIMED','OBSERVED','UNKNOWN')),
    version bigint not null default 1 check(version>0),
    claimed_at timestamptz,
    observed_at timestamptz,
    unique(subject_ref,action),
    check((state='NOT_STARTED')=(claimed_at is null)),
    check((state='OBSERVED')=(observed_at is not null))
);
create function enterprise_ai_native_subject_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op='DELETE' then raise exception 'retained native subject'; end if;
    if tg_op='INSERT' then
        if new.state<>'PLANNED' or new.version<>1 then raise exception 'native mapping must start unverified'; end if;
    elsif (to_jsonb(new)-array['state','version','verified_at'])<>(to_jsonb(old)-array['state','version','verified_at'])
        or old.state<>'PLANNED' or new.state<>'VERIFIED' or new.version<>old.version+1 then
        raise exception 'stable native subject identity cannot be replaced';
    end if;
    if new.subject_type<>'ORGANIZATION' and not exists(select 1 from enterprise_ai_native_subject s
        where s.native_id=new.organization_id and s.subject_type='ORGANIZATION' and s.instance_id=new.instance_id) then
        raise exception 'native subject requires same enterprise organization';
    end if;
    if new.state='VERIFIED' and (new.verified_at>clock_timestamp() or new.verified_at<clock_timestamp()-interval '10 seconds') then raise exception 'verification must use current database time'; end if;
    if new.state='VERIFIED' and (not exists(select 1 from enterprise_ai_native_write where subject_ref=new.id and action='CREATE_ENTITY' and state='OBSERVED')
        or (new.subject_type<>'USER' and not exists(select 1 from enterprise_ai_native_write where subject_ref=new.id and action='CREATE_BUDGET' and state='OBSERVED'))
        or (new.subject_type='DEPARTMENT' and not exists(select 1 from enterprise_ai_native_write where subject_ref=new.id and action='CREATE_TEAM' and state='OBSERVED')))
        then raise exception 'native subject needs every original step observed'; end if;
    return new;
end $$;
create trigger enterprise_ai_native_subject_guard before insert or update or delete on enterprise_ai_native_subject
    for each row execute function enterprise_ai_native_subject_guard();
create function enterprise_ai_native_write_guard() returns trigger language plpgsql as $$
begin
    perform id from enterprise_instance where id=1 for update;
    if tg_op='DELETE' then raise exception 'retained native write'; end if;
    if tg_op='INSERT' then
        if new.state<>'NOT_STARTED' or new.version<>1 then raise exception 'native write requires original unsent intent'; end if;
        if not exists(select 1 from enterprise_ai_native_subject s where s.id=new.subject_ref and s.state='PLANNED'
            and (new.action='CREATE_ENTITY' or (new.action='CREATE_BUDGET' and s.subject_type<>'USER') or (new.action='CREATE_TEAM' and s.subject_type='DEPARTMENT'))) then
            raise exception 'native write action differs from original subject';
        end if;
    else
        if (to_jsonb(new)-array['state','version','claimed_at','observed_at'])<>(to_jsonb(old)-array['state','version','claimed_at','observed_at'])
            or new.version<>old.version+1 or old.state='OBSERVED'
            or not ((old.state='NOT_STARTED' and new.state='SEND_CLAIMED') or
                    (old.state='SEND_CLAIMED' and new.state in ('OBSERVED','UNKNOWN')) or (old.state='UNKNOWN' and new.state='OBSERVED'))
            or (old.claimed_at is not null and new.claimed_at is distinct from old.claimed_at) then
            raise exception 'native send claim cannot repeat or change original intent';
        end if;
        if new.state='OBSERVED' and (new.observed_at>clock_timestamp() or new.observed_at<clock_timestamp()-interval '10 seconds') then raise exception 'observation must use current database time'; end if;
        if new.state='SEND_CLAIMED' and (new.claimed_at>clock_timestamp() or new.claimed_at<clock_timestamp()-interval '10 seconds') then
            raise exception 'native send claim must use current database time';
        end if;
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_write_guard before insert or update or delete on enterprise_ai_native_write
    for each row execute function enterprise_ai_native_write_guard();

-- A price revision is part of routing identity; a later price cannot mutate an already used deployment.
create table enterprise_ai_native_model_revision (
    model_id bigint not null,
    model_revision bigint not null,
    price_revision bigint not null,
    deployment_id uuid not null unique,
    route varchar(128) not null unique,
    cost_catalog_id varchar(200) not null,
    cost_catalog_version varchar(128) not null,
    cost_catalog_digest char(64) not null check(cost_catalog_digest ~ '^[0-9a-f]{64}$'),
    effective_cost_digest char(64) not null check(effective_cost_digest ~ '^[0-9a-f]{64}$'),
    effective_cost_snapshot jsonb not null check(jsonb_typeof(effective_cost_snapshot)='object' and effective_cost_snapshot<>'{}'::jsonb),
    currency char(3) not null check(currency='CNY'),
    created_at timestamptz not null default clock_timestamp(),
    primary key(model_id,model_revision,price_revision),
    foreign key(model_id,model_revision,price_revision) references enterprise_ai_price_revision(model_id,model_revision,revision),
    check(route='dw-model-'||model_id||'-r'||model_revision||'-p'||price_revision)
);
create trigger enterprise_ai_native_model_revision_immutable before update or delete on enterprise_ai_native_model_revision
    for each row execute function enterprise_ai_reject_snapshot_mutation();

create function enterprise_ai_native_model_revision_guard() returns trigger language plpgsql as $$
begin
    perform enterprise_ai_revision_require_available(new.model_id,new.model_revision);
    if not exists(select 1 from enterprise_ai_price_revision p where p.model_id=new.model_id and p.model_revision=new.model_revision
        and p.revision=new.price_revision and p.currency='CNY' and p.cost_source='LITELLM_NATIVE') then
        raise exception 'native deployment requires an explicit native CNY price revision';
    end if;
    return new;
end $$;
create trigger enterprise_ai_native_model_revision_guard before insert on enterprise_ai_native_model_revision
    for each row execute function enterprise_ai_native_model_revision_guard();
