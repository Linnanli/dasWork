-- Scheduling metadata only. The original credential, gateway owner and cleanup
-- state remain authoritative; a claim cannot issue, deliver or activate a Key.
CREATE TABLE public.enterprise_ai_native_credential_cleanup_retry (
    credential_id uuid PRIMARY KEY REFERENCES public.enterprise_ai_native_credential(id),
    attempt_count bigint NOT NULL CHECK (attempt_count > 0),
    retry_at timestamptz NOT NULL,
    claim_token uuid,
    claim_expires_at timestamptz,
    CHECK ((claim_token IS NULL) = (claim_expires_at IS NULL))
);

CREATE INDEX enterprise_ai_native_credential_cleanup_retry_due
    ON public.enterprise_ai_native_credential_cleanup_retry(retry_at, credential_id);
