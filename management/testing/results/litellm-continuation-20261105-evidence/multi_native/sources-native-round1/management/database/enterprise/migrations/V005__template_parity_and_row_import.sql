-- Row imports retain successful rows; each row and its audit/command commit together.
alter table enterprise_import_batch drop constraint enterprise_import_batch_mode_check;
alter table enterprise_import_batch add constraint enterprise_import_batch_mode_check check (mode in ('ADD','UPDATE','UPSERT'));
create table enterprise_import_row (
    batch_id varchar(128) not null references enterprise_import_batch(id),
    row_number integer not null,
    result jsonb not null,
    created_at timestamptz not null default now(),
    primary key (batch_id,row_number)
);

alter table sys_dept alter column email type varchar(254);
