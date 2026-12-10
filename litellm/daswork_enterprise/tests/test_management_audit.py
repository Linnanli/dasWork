import os
from datetime import datetime, timezone
from unittest import IsolatedAsyncioTestCase
from unittest.mock import AsyncMock, MagicMock, patch

import litellm
from litellm.proxy import proxy_server
from litellm.proxy._types import LiteLLM_AuditLogs, LitellmTableNames
from litellm.proxy.management_helpers import audit_logs


class ManagementAuditTest(IsolatedAsyncioTestCase):
    async def test_explicit_disable_skips_single_and_batch_writes(self):
        row = LiteLLM_AuditLogs(id="row", updated_at=datetime.now(timezone.utc), object_id="fixture",
                                table_name=LitellmTableNames.KEY_TABLE_NAME, action="updated")
        database = MagicMock()
        with (
            patch.object(proxy_server, "prisma_client", database),
            patch.dict(os.environ, {"LITELLM_STORE_AUDIT_LOGS": "false"}),
            patch.object(litellm, "store_audit_logs", None),
        ):
            self.assertFalse(audit_logs.is_audit_logging_enabled())
            await audit_logs.create_audit_log_for_update(row)
            await audit_logs.create_audit_logs_for_updates((row,))
        self.assertFalse(database.mock_calls)

    async def test_enabled_database_write_keeps_external_callbacks_inactive(self):
        row = LiteLLM_AuditLogs(id="row", updated_at=datetime.now(timezone.utc), object_id="fixture",
                                table_name=LitellmTableNames.KEY_TABLE_NAME, action="updated")
        database = MagicMock()
        insert = database.db.litellm_auditlog.create_many = AsyncMock(return_value=1)
        with (
            patch.object(proxy_server, "prisma_client", database),
            patch.dict(os.environ, {"LITELLM_STORE_AUDIT_LOGS": "false"}),
            patch.object(litellm, "store_audit_logs", True),
            patch.object(audit_logs, "_dispatch_audit_log_to_callbacks", new_callable=AsyncMock) as dispatch,
        ):
            await audit_logs.create_audit_log_for_update(row)
            await audit_logs.drain_audit_tasks()
        insert.assert_awaited_once_with(data=(row.model_dump(exclude_none=True),))
        dispatch.assert_not_awaited()
