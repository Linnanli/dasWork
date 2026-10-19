-- Authorization uses the existing organization; no copy of the department/user tree.
alter table enterprise_ai_control_state add column organization_version bigint not null default 1 check (organization_version > 0);
update enterprise_ai_control_state c set organization_version=i.organization_version from enterprise_instance i where i.id=c.instance_id;

create table enterprise_ai_model_default (
    instance_id smallint primary key references enterprise_instance(id),
    model_id bigint references enterprise_ai_model(id),
    version bigint not null default 1 check (version > 0),
    updated_at timestamptz not null default now()
);
insert into enterprise_ai_model_default(instance_id) values (1);

create table enterprise_ai_model_grant (
    subject_type varchar(16) not null check (subject_type in ('ENTERPRISE','DEPARTMENT','USER')),
    subject_id bigint not null check (subject_id > 0),
    allow_mode varchar(16) not null check (allow_mode in ('EXPLICIT','INHERIT')),
    version bigint not null check (version > 0),
    updated_at timestamptz not null default now(),
    primary key(subject_type,subject_id),
    check (subject_type <> 'ENTERPRISE' or (subject_id=1 and allow_mode='EXPLICIT'))
);
create table enterprise_ai_model_grant_item (
    subject_type varchar(16) not null,
    subject_id bigint not null,
    model_id bigint not null references enterprise_ai_model(id),
    permission varchar(8) not null check (permission in ('ALLOW','DENY')),
    primary key(subject_type,subject_id,model_id),
    foreign key(subject_type,subject_id) references enterprise_ai_model_grant(subject_type,subject_id)
);
create index enterprise_ai_grant_model on enterprise_ai_model_grant_item(model_id,subject_type,subject_id);
create function enterprise_ai_validate_grant() returns trigger language plpgsql as $$
declare g enterprise_ai_model_grant;
begin
    select * into g from enterprise_ai_model_grant where subject_type=new.subject_type and subject_id=new.subject_id;
    if not found then return new; end if;
    if (g.subject_type='DEPARTMENT' and not exists (select 1 from sys_dept where dept_id=g.subject_id and del_flag='0')) or
       (g.subject_type='USER' and not exists (select 1 from sys_user where user_id=g.subject_id and del_flag='0')) then
        raise exception 'AI grant subject does not exist';
    end if;
    if g.allow_mode='INHERIT' and exists (select 1 from enterprise_ai_model_grant_item where subject_type=g.subject_type and subject_id=g.subject_id and permission='ALLOW') then
        raise exception 'INHERIT cannot contain ALLOW';
    end if;
    return new;
end;
$$;
create constraint trigger enterprise_ai_grant_valid after insert or update on enterprise_ai_model_grant
    deferrable initially deferred for each row execute function enterprise_ai_validate_grant();
create constraint trigger enterprise_ai_grant_item_valid after insert or update on enterprise_ai_model_grant_item
    deferrable initially deferred for each row execute function enterprise_ai_validate_grant();

-- Durable local control intentions. Future diagnostic/admission owners acknowledge their own work.
-- PENDING never means an external key, task or route was successfully revoked/cleaned.
create table enterprise_ai_control_outbox (
    id uuid primary key,
    event_type varchar(32) not null check (event_type in ('GRANT_CHANGED','DEFAULT_CHANGED','MODEL_DISABLED','PROVIDER_DISABLED','ORGANIZATION_CHANGED','CATALOG_CHANGED')),
    target_type varchar(16) not null check (target_type in ('INSTANCE','ENTERPRISE','DEPARTMENT','USER','MODEL','PROVIDER')),
    target_id bigint not null check (target_id > 0),
    aggregate_version bigint not null check (aggregate_version > 0),
    control_version bigint not null check (control_version > 0),
    policy_epoch bigint not null check (policy_epoch > 0),
    organization_version bigint not null check (organization_version > 0),
    state varchar(16) not null default 'PENDING' check (state in ('PENDING','RUNNING','DONE','UNKNOWN','FAILED')),
    created_at timestamptz not null default now(),
    unique(control_version,event_type,target_type,target_id)
);
create index enterprise_ai_control_pending on enterprise_ai_control_outbox(state,created_at,id);
