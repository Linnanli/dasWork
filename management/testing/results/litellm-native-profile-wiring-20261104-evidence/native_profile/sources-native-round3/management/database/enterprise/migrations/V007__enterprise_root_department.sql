-- Enterprise identity is represented by one protected root department.
alter table enterprise_instance add column root_dept_id bigint;

do $$
declare
    instance enterprise_instance%rowtype;
    root_id bigint := 1761200000000001000;
    root_code varchar(64) := 'ENTERPRISE_ROOT';
    suffix integer := 0;
begin
    select * into strict instance from enterprise_instance where id=1 for update;
    if instance.state = 'READY' then
        if instance.first_admin_id is null or not exists (
            select 1 from sys_user where user_id=instance.first_admin_id and del_flag='0'
        ) then
            raise exception 'Enterprise root migration requires a valid initialized administrator';
        end if;
        while exists (select 1 from sys_dept where dept_id=root_id) loop
            root_id := root_id + 1;
        end loop;
        while exists (select 1 from sys_dept where dept_code=root_code) loop
            suffix := suffix + 1;
            root_code := 'ENTERPRISE_ROOT_' || suffix;
        end loop;
        insert into sys_dept(dept_id,parent_id,ancestors,dept_name,dept_code,order_num,status,del_flag,
            create_by,create_time,update_by,update_time)
        values(root_id,0,'0','企业',root_code,0,'0','0',instance.first_admin_id,now(),instance.first_admin_id,now());

        -- Preserve department IDs, memberships and independent management grants.
        update sys_dept set parent_id=root_id
            where dept_id<>root_id and del_flag='0' and coalesce(parent_id,0)=0;
        with recursive tree as (
            select dept_id,'0'::text as ancestors,array[dept_id] as path from sys_dept where dept_id=root_id
            union all
            select d.dept_id,t.ancestors || ',' || t.dept_id,t.path || d.dept_id
            from sys_dept d join tree t on d.parent_id=t.dept_id
            where d.del_flag='0' and not d.dept_id=any(t.path)
        )
        update sys_dept d set ancestors=t.ancestors,version=d.version+1,update_time=now()
            from tree t where d.dept_id=t.dept_id and d.ancestors is distinct from t.ancestors;
        if exists (select 1 from sys_dept where del_flag='0' and dept_id<>root_id
            and (ancestors is null or not root_id::text=any(string_to_array(ancestors,',')))) then
            raise exception 'Enterprise department tree contains an orphan or cycle; migration rolled back';
        end if;
        update sys_user set dept_id=root_id,version=version+1,update_time=now()
            where user_id=instance.first_admin_id and dept_id is null;
        update enterprise_instance set root_dept_id=root_id,organization_version=organization_version+1,version=version+1 where id=1;
        insert into enterprise_audit(actor_id,actor_login,action,object_type,object_id,before_value,after_value,reason,result)
        values(instance.first_admin_id,'deployment','MIGRATE_ENTERPRISE_ROOT','INSTANCE','1',
            '{}'::jsonb,jsonb_build_object('rootDepartmentId',root_id::text,'enterpriseName','企业'),
            'V007 补齐企业根部门并保留有效组织归属','SUCCESS');
    elsif exists(select 1 from sys_dept where del_flag='0') then
        raise exception 'Uninitialized or blocked enterprise data requires explicit recovery before root migration';
    end if;
end;
$$;

alter table enterprise_instance add constraint enterprise_ready_root
    check (state <> 'READY' or root_dept_id is not null);
alter table sys_dept add constraint enterprise_department_parent
    check (del_flag <> '0' or parent_id is not null);
create unique index enterprise_single_root on sys_dept ((parent_id)) where parent_id=0 and del_flag='0';

create function enterprise_protect_root_department() returns trigger language plpgsql as $$
begin
    if old.dept_id = (select root_dept_id from enterprise_instance where id=1) then
        if tg_op='DELETE' then
            raise exception 'Enterprise root department cannot be deleted';
        end if;
        if new.parent_id is distinct from 0::bigint or new.status is distinct from '0'::bpchar
            or new.del_flag is distinct from '0'::bpchar then
            raise exception 'Enterprise root department cannot be moved, disabled or deleted';
        end if;
    end if;
    if tg_op='DELETE' then return old; end if;
    return new;
end;
$$;
create trigger enterprise_root_department_guard before update or delete on sys_dept
    for each row execute function enterprise_protect_root_department();
