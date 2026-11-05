-- Necessary business association only. Secrets and native credential configuration remain in LiteLLM.
alter table enterprise_ai_provider add column native_credential_name text;
alter table enterprise_ai_provider add column native_credential_saved_at timestamptz;

-- Preserve the native name already used by existing models; overwrites must target that same object.
update enterprise_ai_provider p set native_credential_name=c.native_name
from enterprise_ai_native_provider_credential c
where c.provider_id=p.id and c.credential_version=p.current_credential_version;

alter table enterprise_ai_provider add constraint enterprise_ai_provider_native_credential_name_check
    check (native_credential_name is null or native_credential_name ~ ('^dw-provider-' || id || '-(managed|c[1-9][0-9]*)$'));
alter table enterprise_ai_provider add constraint enterprise_ai_provider_native_credential_saved_check
    check (native_credential_saved_at is null or native_credential_name is not null);

comment on column enterprise_ai_provider.native_credential_name is
    'Current native credential identifier for direct saves and model binding; no secret or original-operation proof.';
comment on column enterprise_ai_provider.native_credential_saved_at is
    'Last locally committed direct-save ACK time; does not confirm any later unknown write or model adoption.';
