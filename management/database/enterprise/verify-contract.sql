\set ON_ERROR_STOP on
begin;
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
