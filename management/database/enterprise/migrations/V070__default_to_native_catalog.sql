alter table enterprise_ai_control_state alter column catalog_owner set default 'LITELLM';

-- Empty installations have no Java catalog references to translate.
update enterprise_ai_control_state
set catalog_owner = 'LITELLM'
where catalog_owner = 'JAVA'
    and not exists (select 1 from enterprise_ai_model)
    and not exists (select 1 from enterprise_ai_provider)
    and not exists (select 1 from enterprise_ai_named_credential)
    and not exists (
        select 1 from sys_user_role assignment join sys_role role using (role_id)
        where role.role_key = 'EMPLOYEE'
    )
    and not exists (select 1 from enterprise_ai_model_grant)
    and not exists (select 1 from enterprise_ai_session_key)
    and not exists (select 1 from enterprise_ai_model_default where model_id is not null);
