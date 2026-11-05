-- Keep historical reports readable, but never invent their missing business binding.
alter table enterprise_ai_native_model_check_intent add column qualification_binding jsonb;
alter table enterprise_ai_native_model_check_intent add constraint native_check_business_binding_shape
    check(qualification_binding is null or (jsonb_typeof(qualification_binding)='object'
        and qualification_binding ?& array['modelId','revision','priceRevision','configDigest','providerId',
            'providerConfigVersion','credentialVersion','providerDisableEpoch','modelDisableEpoch']
        and qualification_binding-array['modelId','revision','priceRevision','configDigest','providerId',
            'providerConfigVersion','credentialVersion','providerDisableEpoch','modelDisableEpoch']='{}'::jsonb));

-- All fields come from current local owners. This is an identity, not a qualification grant.
create function enterprise_ai_native_model_business_binding(model bigint,revision bigint,price bigint)
returns jsonb language sql stable as $function$
    select jsonb_build_object('modelId',m.id::text,'revision',r.revision::text,'priceRevision',ref.price_revision::text,
        'configDigest',r.config_digest::text,'providerId',r.provider_id::text,
        'providerConfigVersion',r.provider_config_version::text,'credentialVersion',ref.credential_version::text,
        'providerDisableEpoch',p.disable_epoch::text,'modelDisableEpoch',m.disable_epoch::text)
    from enterprise_ai_model m join enterprise_ai_model_revision r on r.model_id=m.id and r.revision=$2
    join enterprise_ai_provider p on p.id=r.provider_id
    join enterprise_ai_native_model_credential ref
        on (ref.model_id,ref.model_revision,ref.price_revision)=(m.id,r.revision,$3) and ref.provider_id=r.provider_id
    where m.id=$1
$function$;

create function enterprise_ai_native_check_business_binding_guard()
returns trigger language plpgsql as $function$
begin
    if new.qualification_binding is not null then
        raise exception 'native check business binding is captured by its original database transaction';
    end if;
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    new.qualification_binding:=enterprise_ai_native_model_business_binding(new.model_id,new.model_revision,new.price_revision);
    if new.qualification_binding is null then
        raise exception 'native check requires its original provider, credential and disable binding';
    end if;
    return new;
end $function$;
-- Existing admission guards run first and keep their original contract/error ordering.
create trigger zz_native_check_business_binding_guard before insert on enterprise_ai_native_model_check_intent
    for each row execute function enterprise_ai_native_check_business_binding_guard();

-- A caller cannot bypass the Java comparison by constructing an activation intent or receipt directly.
create function enterprise_ai_native_activation_check_binding_guard()
returns trigger language plpgsql as $function$
declare model bigint; revision bigint; price bigint; original_check uuid; frozen jsonb; current_binding jsonb; candidate jsonb;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    if tg_table_name='enterprise_ai_native_model_activation_intent' then
        model:=new.model_id; revision:=new.model_revision; price:=new.price_revision; original_check:=new.check_id;
        candidate:=new.snapshot;
    else
        select i.model_id,i.model_revision,i.price_revision,i.check_id,i.snapshot
            into model,revision,price,original_check,candidate
            from enterprise_ai_native_model_activation_intent i where i.operation_id=new.operation_id;
    end if;
    select d.qualification_binding into frozen from enterprise_ai_native_model_check_intent d
        join enterprise_ai_native_model_revision n on (n.model_id,n.model_revision,n.price_revision)=(d.model_id,d.model_revision,d.price_revision)
        where d.check_id=original_check and d.model_id=model and d.model_revision=revision and d.price_revision=price
            and d.deployment_id=n.deployment_id and d.effective_cost_digest=n.effective_cost_digest;
    current_binding:=enterprise_ai_native_model_business_binding(model,revision,price);
    if frozen is null or current_binding is null or frozen<>current_binding
        or not exists(select 1 from enterprise_ai_provider p where p.id=(frozen->>'providerId')::bigint
            and p.state='ENABLED' and p.current_config_version=(frozen->>'providerConfigVersion')::bigint)
        or exists(select 1 from enterprise_ai_native_credential_reference_fence f
            where f.provider_id=(frozen->>'providerId')::bigint and f.credential_version=(frozen->>'credentialVersion')::bigint)
        or frozen is distinct from jsonb_build_object('modelId',candidate->>'modelId','revision',candidate->>'revision',
            'priceRevision',candidate->>'priceRevision','configDigest',candidate->>'configDigest',
            'providerId',candidate->>'providerId','providerConfigVersion',candidate->>'providerConfigVersion',
            'credentialVersion',candidate->>'credentialVersion','providerDisableEpoch',candidate->>'providerDisableEpoch',
            'modelDisableEpoch',candidate->>'modelDisableEpoch')
    then raise exception 'native activation requires the unchanged original check business binding'; end if;
    return new;
end $function$;
create trigger zz_native_activation_check_binding_guard before insert on enterprise_ai_native_model_activation_intent
    for each row execute function enterprise_ai_native_activation_check_binding_guard();
create trigger zz_native_activation_receipt_check_binding_guard before insert on enterprise_ai_native_model_activation_receipt
    for each row execute function enterprise_ai_native_activation_check_binding_guard();

-- Check again at the irreversible Key/send claims, after any worker observation and before an upstream request.
create function enterprise_ai_native_check_dispatch_binding_guard()
returns trigger language plpgsql as $function$
declare original enterprise_ai_native_model_check_intent%rowtype; frozen jsonb;
begin
    perform id from enterprise_instance where id=1 for update;
    perform instance_id from enterprise_ai_control_state where instance_id=1 for update;
    select * into original from enterprise_ai_native_model_check_intent where operation_id=new.operation_id;
    frozen:=original.qualification_binding;
    if frozen is null or frozen is distinct from enterprise_ai_native_model_business_binding(
            original.model_id,original.model_revision,original.price_revision)
        or not exists(select 1 from enterprise_ai_provider p where p.id=(frozen->>'providerId')::bigint
            and p.state='ENABLED' and p.current_config_version=(frozen->>'providerConfigVersion')::bigint)
        or exists(select 1 from enterprise_ai_native_credential_reference_fence f
            where f.provider_id=(frozen->>'providerId')::bigint and f.credential_version=(frozen->>'credentialVersion')::bigint)
    then raise exception 'native diagnostic dispatch requires unchanged original business binding'; end if;
    return new;
end $function$;
create trigger zz_native_check_key_dispatch_binding_guard before insert on enterprise_ai_native_model_check_key_claim
    for each row execute function enterprise_ai_native_check_dispatch_binding_guard();
create trigger zz_native_check_call_dispatch_binding_guard before insert on enterprise_ai_native_model_check_call_claim
    for each row execute function enterprise_ai_native_check_dispatch_binding_guard();
