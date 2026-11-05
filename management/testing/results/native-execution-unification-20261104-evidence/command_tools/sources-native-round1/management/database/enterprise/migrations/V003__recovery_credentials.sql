-- Recovery keeps an existing active administrator identity and uses a separate restricted credential.
alter table sys_user drop constraint sys_user_credential_kind_check;
alter table sys_user add constraint sys_user_credential_kind_check
    check (credential_kind in ('INITIAL','RESET','RECOVERY'));
alter table enterprise_delivery drop constraint enterprise_delivery_kind_check;
alter table enterprise_delivery add constraint enterprise_delivery_kind_check
    check (kind in ('INITIAL','RESET','RECOVERY'));
