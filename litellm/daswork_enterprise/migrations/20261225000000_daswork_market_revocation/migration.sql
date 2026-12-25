CREATE TABLE "DasWork_MarketRevocation" (
    item_id TEXT PRIMARY KEY REFERENCES "LiteLLM_ClaudeCodePluginTable"(id) ON DELETE CASCADE,
    force_disabled BOOLEAN NOT NULL,
    revocation_revision BIGINT NOT NULL,
    last_revocation_id TEXT NOT NULL
);
