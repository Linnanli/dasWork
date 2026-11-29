-- Run on the LiteLLM PostgreSQL database before switching a legacy gateway.
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;

WITH model_metadata AS (
  SELECT model_id, model_name, model_info,
         CASE
           WHEN jsonb_typeof(model_info) = 'object' THEN model_info
           WHEN jsonb_typeof(model_info) = 'string'
                AND (model_info #>> '{}') IS JSON OBJECT
             THEN (model_info #>> '{}')::jsonb
         END AS metadata
  FROM "LiteLLM_ProxyModelTable"
)
SELECT model_id, model_name,
       CASE WHEN metadata IS NULL THEN 'REVIEW_MODEL_INFO'
            WHEN jsonb_typeof(metadata -> 'off_peak_pricing') <> 'object' THEN 'REVIEW_SCHEDULE'
            ELSE 'DATE_RULE' END AS review_reason,
       metadata #> '{off_peak_pricing,off_peak_dates}' AS off_peak_dates
FROM model_metadata
WHERE (model_info IS NOT NULL AND model_info <> 'null'::jsonb AND metadata IS NULL)
   OR (metadata -> 'off_peak_pricing' IS NOT NULL
       AND metadata -> 'off_peak_pricing' <> 'null'::jsonb
       AND (jsonb_typeof(metadata -> 'off_peak_pricing') <> 'object'
            OR (metadata -> 'off_peak_pricing') ? 'off_peak_dates'))
ORDER BY model_name, model_id;

COMMIT;
