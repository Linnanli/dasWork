-- Explicit V3 terminal evidence; V1/V2 signed payloads and receipts retain their original bytes.
-- Ownership, current lifecycle, unresolved operations and atomic closure guards are unchanged.
CREATE OR REPLACE FUNCTION public.enterprise_ai_generation_closure_challenge_guard()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare logical text; a jsonb;
begin
    if tg_op='DELETE' then raise exception 'CLOSURE_CHALLENGE_RETAINED'; end if;
    if tg_op='INSERT' and new.consumed_at is not null then raise exception 'CLOSURE_CHALLENGE_PRECONSUMED'; end if;
    if tg_op='UPDATE' then
        if (to_jsonb(new)-'consumed_at')<>(to_jsonb(old)-'consumed_at') or old.consumed_at is not null or new.consumed_at is null
        then raise exception 'CLOSURE_CHALLENGE_IMMUTABLE'; end if;
        new.consumed_at=clock_timestamp();if new.consumed_at>=old.expires_at then raise exception 'CLOSURE_CHALLENGE_EXPIRED'; end if;
    end if;
    if not enterprise_ai_generation_closure_owner_current(new) then raise exception 'CLOSURE_OWNER_UNAVAILABLE'; end if;
    a=new.intent->'activityEvidence';
    if new.intent->>'schemaVersion' is distinct from '1' or new.intent->>'operationId' is distinct from new.operation_id::text
        or new.intent->>'taskId' is distinct from new.task_id::text or new.intent->>'generation' is distinct from new.generation::text
        or new.intent->>'expectedVersion' is distinct from new.expected_version::text
        or new.intent->>'preparationOperationId' is distinct from new.preparation_operation_id::text
        or new.intent->>'lifecycleOperationId' is distinct from new.lifecycle_operation_id::text
        or new.intent->>'executionInstanceId' is distinct from new.execution_instance_id::text
        or coalesce(new.intent->>'nativeThreadId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or coalesce(new.intent->>'nativeTurnId','') !~ '^[A-Za-z0-9._:-]{1,128}$'
        or coalesce(new.intent->>'nativeResult','') not in ('COMPLETED','FAILED','INTERRUPTED')
        or not ((a->>'schemaVersion'='1' and a->>'profile'='MAIN_NATIVE_TEXT_ACTIVITY_V1')
            or (a->>'schemaVersion'='2' and a->>'profile'='MAIN_NATIVE_WORKBENCH_ACTIVITY_V2')
            or (a->>'schemaVersion'='3' and a->>'profile'='MAIN_NATIVE_EXECUTION_TERMINAL_V3'))
        or a->>'schemaVersion' is null or a->>'profile' is null
        or a->>'nativeThreadId' is distinct from new.intent->>'nativeThreadId'
        or a->>'nativeTurnId' is distinct from new.intent->>'nativeTurnId' or a->>'nativeResult' is distinct from new.intent->>'nativeResult'
        or (a->>'schemaVersion'='3' and a-array['schemaVersion','profile','nativeThreadId','nativeTurnId','nativeResult']<>'{}'::jsonb)
        or (a->>'schemaVersion'<>'3' and (
            coalesce(a->>'digest','') !~ '^[0-9a-f]{64}$'
        or coalesce(a->>'itemCount','') !~ '^[1-9][0-9]{0,3}$' or (a->>'itemCount')::integer>4096
        or coalesce(a->>'observedItemCount','') !~ '^(0|[1-9][0-9]{0,3})$' or (a->>'observedItemCount')::integer>(a->>'itemCount')::integer))
    then raise exception 'CLOSURE_INTENT_INVALID'; end if;
    if a->>'schemaVersion'='3' then
        logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","expectedVersion":"%s","preparationOperationId":"%s","lifecycleOperationId":"%s","executionInstanceId":"%s","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","activityEvidence":{"schemaVersion":3,"profile":"MAIN_NATIVE_EXECUTION_TERMINAL_V3","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s"}}',
            new.operation_id,new.task_id,new.generation,new.expected_version,new.preparation_operation_id,new.lifecycle_operation_id,new.execution_instance_id,
            new.intent->>'nativeThreadId',new.intent->>'nativeTurnId',new.intent->>'nativeResult',a->>'nativeThreadId',a->>'nativeTurnId',a->>'nativeResult');
    else
    logical=format('{"schemaVersion":1,"operationId":"%s","taskId":"%s","generation":"%s","expectedVersion":"%s","preparationOperationId":"%s","lifecycleOperationId":"%s","executionInstanceId":"%s","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","activityEvidence":{"schemaVersion":%s,"profile":"%s","nativeThreadId":"%s","nativeTurnId":"%s","nativeResult":"%s","itemCount":%s,"observedItemCount":%s,"digest":"%s"}}',
        new.operation_id,new.task_id,new.generation,new.expected_version,new.preparation_operation_id,new.lifecycle_operation_id,new.execution_instance_id,
        new.intent->>'nativeThreadId',new.intent->>'nativeTurnId',new.intent->>'nativeResult',a->>'schemaVersion',a->>'profile',a->>'nativeThreadId',a->>'nativeTurnId',a->>'nativeResult',a->>'itemCount',a->>'observedItemCount',a->>'digest');
    end if;
    if new.intent is distinct from logical::jsonb or new.body_hash<>encode(sha256(convert_to(logical,'UTF8')),'hex') then raise exception 'CLOSURE_CANONICAL_INTENT_INVALID'; end if;
    return new;
end $function$;
