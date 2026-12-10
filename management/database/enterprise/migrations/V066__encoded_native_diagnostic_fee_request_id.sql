-- Preserve original diagnostic observations and allow native Responses log keys.
alter table enterprise_ai_native_model_check_fee_observation
    alter column native_request_id type varchar(2048),
    drop constraint enterprise_ai_native_model_check_fee_observation_check,
    add constraint native_check_fee_observation_payload check (
        (state='PRESENT' and native_request_id is not null and (
            (length(native_request_id) <= 256 and native_request_id ~ '^[A-Za-z0-9._:-]+$')
            or (native_request_id ~ '^resp_(v2:gcm:)?[A-Za-z0-9_+/-]{24,}={0,2}$'
                and mod(length(native_request_id) - case when left(native_request_id,12)='resp_v2:gcm:' then 12 else 5 end, 4)=0)
        ) and raw_amount is not null
        and native_started_at is not null and native_ended_at is not null and native_ended_at>=native_started_at
        and native_ended_at<=observed_at+interval '5 seconds'
        and (native_status is null or native_status ~ '^[A-Za-z0-9_-]{1,64}$'))
        or (state<>'PRESENT' and native_request_id is null and raw_amount is null and native_status is null
            and native_started_at is null and native_ended_at is null)
    );
