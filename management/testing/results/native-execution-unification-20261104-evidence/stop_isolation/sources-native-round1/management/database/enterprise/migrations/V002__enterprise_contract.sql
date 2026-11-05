-- Enterprise management data contract; executed only by the explicit migration runner.
alter table sys_user alter column user_name type varchar(64);
alter table sys_user alter column nick_name type varchar(80);
alter table sys_user alter column email type varchar(254);
alter table sys_user alter column password type varchar(255);
alter table sys_user add column job_number varchar(64);
alter table sys_user add column account_status varchar(16) not null default 'PENDING'
    check (account_status in ('PENDING','ACTIVE','DISABLED'));
alter table sys_user add column disabled_previous_status varchar(16)
    check (disabled_previous_status in ('PENDING','ACTIVE'));
alter table sys_user add column version bigint not null default 1 check (version > 0);
alter table sys_user add column auth_version bigint not null default 1 check (auth_version > 0);
alter table sys_user add column credential_hash varchar(255);
alter table sys_user add column credential_kind varchar(16) check (credential_kind in ('INITIAL','RESET'));
alter table sys_user add column credential_generation bigint not null default 0;
alter table sys_user add column credential_expires_at timestamptz;
-- Keep deleted and disabled accounts reserved: no partial index on account names.
create unique index enterprise_user_login_unique on sys_user (lower(user_name));
create unique index enterprise_user_job_unique on sys_user (job_number)
    where job_number is not null and job_number <> '';

alter table sys_dept alter column dept_name type varchar(80);
alter table sys_dept add column dept_code varchar(64);
alter table sys_dept add column version bigint not null default 1 check (version > 0);
create unique index enterprise_dept_code_unique on sys_dept (dept_code);

create table enterprise_instance (
    id integer primary key check (id = 1),
    state varchar(24) not null check (state in ('NOT_INITIALIZED','READY','BLOCKED')),
    first_admin_id bigint,
    organization_version bigint not null default 1,
    version bigint not null default 1,
    initialized_at timestamptz
);
insert into enterprise_instance (id,state) values (1,'NOT_INITIALIZED');

create table enterprise_management_scope (
    user_id bigint not null references sys_user(user_id),
    dept_id bigint not null references sys_dept(dept_id),
    include_children boolean not null default true,
    primary key (user_id,dept_id)
);
create index enterprise_scope_dept_idx on enterprise_management_scope(dept_id);

create table enterprise_command (
    command_id varchar(128) primary key,
    actor_id bigint not null,
    command_type varchar(64) not null,
    target varchar(128),
    request_hash varchar(64) not null,
    result jsonb not null,
    created_at timestamptz not null default now()
);
create index enterprise_command_actor_idx on enterprise_command(actor_id,created_at);

create table enterprise_audit (
    id bigserial primary key,
    actor_id bigint,
    actor_login varchar(64),
    action varchar(64) not null,
    object_type varchar(32) not null,
    object_id varchar(128),
    before_value jsonb,
    after_value jsonb,
    reason varchar(500),
    result varchar(32) not null,
    created_at timestamptz not null default now()
);
create index enterprise_audit_object_idx on enterprise_audit(object_type,object_id,created_at desc,id desc);

-- No password, reset code or encrypted delivery blob belongs in PostgreSQL backups.
create table enterprise_delivery (
    id varchar(128) primary key,
    user_id bigint not null references sys_user(user_id),
    generation bigint not null,
    kind varchar(16) not null check (kind in ('INITIAL','RESET')),
    expires_at timestamptz not null,
    claimed_at timestamptz,
    invalidated_at timestamptz,
    created_by bigint,
    created_at timestamptz not null default now()
);
create index enterprise_delivery_user_idx on enterprise_delivery(user_id,generation);

create table enterprise_import_batch (
    id varchar(128) primary key,
    actor_id bigint not null,
    kind varchar(16) not null check (kind in ('DEPARTMENTS','PEOPLE')),
    mode varchar(16) not null check (mode in ('ADD','UPDATE')),
    state varchar(24) not null,
    file_hash varchar(64) not null,
    organization_version bigint not null,
    preview jsonb not null,
    result jsonb,
    created_at timestamptz not null default now(),
    expires_at timestamptz not null
);
create index enterprise_import_actor_idx on enterprise_import_batch(actor_id,created_at);

-- Fixed business roles are unrelated to the upstream hard-coded super-admin role.
insert into sys_role (role_id,role_name,role_key,role_sort,data_scope,menu_check_strictly,dept_check_strictly,status,del_flag,create_time,remark)
values
 (1761300000000001001,'企业管理员','ENTERPRISE_ADMIN',1,'1',true,true,'0','0',now(),'固定业务角色'),
 (1761300000000001002,'部门管理员','DEPARTMENT_ADMIN',2,'2',true,true,'0','0',now(),'管理范围按用户独立授权'),
 (1761300000000001003,'普通员工','EMPLOYEE',3,'5',true,true,'0','0',now(),'固定业务角色');
create unique index enterprise_user_single_role on sys_user_role(user_id);
create unique index enterprise_role_key_unique on sys_role(role_key);

create function enterprise_immutable_identity() returns trigger language plpgsql as $$
begin
    if tg_table_name = 'sys_user' then
        if new.user_name is distinct from old.user_name then
            raise exception 'enterprise login is immutable';
        end if;
    elsif tg_table_name = 'sys_dept' then
        if new.dept_code is distinct from old.dept_code then
            raise exception 'enterprise department code is immutable';
        end if;
    end if;
    return new;
end;
$$;
create trigger enterprise_user_identity before update of user_name on sys_user
    for each row execute function enterprise_immutable_identity();
create trigger enterprise_dept_identity before update of dept_code on sys_dept
    for each row execute function enterprise_immutable_identity();
