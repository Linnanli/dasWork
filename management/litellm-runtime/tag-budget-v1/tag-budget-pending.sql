CREATE TABLE "Daswork_TagBudgetPending" (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    tag_name text NOT NULL,
    spend double precision NOT NULL,
    period text,
    event_id text,
    confirmed boolean NOT NULL DEFAULT FALSE,
    settled boolean NOT NULL DEFAULT FALSE,
    CHECK (period IS NULL OR spend = 0)
);

CREATE INDEX daswork_tag_budget_pending_name
    ON "Daswork_TagBudgetPending" (tag_name) WHERE period IS NULL;

CREATE UNIQUE INDEX daswork_tag_budget_period_name
    ON "Daswork_TagBudgetPending" (tag_name) WHERE period IS NOT NULL;

CREATE UNIQUE INDEX daswork_tag_budget_event
    ON "Daswork_TagBudgetPending" (event_id, tag_name) WHERE event_id IS NOT NULL;

CREATE INDEX daswork_settled_tag_budget_event
    ON "Daswork_TagBudgetPending" (event_id) WHERE settled;
