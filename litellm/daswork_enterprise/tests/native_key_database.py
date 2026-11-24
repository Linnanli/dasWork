from collections.abc import AsyncGenerator
from contextlib import asynccontextmanager
from functools import lru_cache
from importlib.resources import files
from os import environ
from pathlib import Path
from subprocess import run
from sys import executable
from typing import Final, TypeVar
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from uuid import uuid4

import pytest
from psycopg import AsyncConnection, sql
from psycopg.rows import AsyncRowFactory

from litellm.proxy import proxy_server
from litellm.proxy.common_utils.user_api_key_cache import UserApiKeyCache
from litellm.proxy.utils import PrismaClient
from litellm.repositories.database import Database

_Row = TypeVar("_Row")  # rebind-ok: TypeVar declarations cannot have a variable annotation.


@lru_cache(maxsize=1)
def _schema_ddl() -> str:
    bundled: Final = Path("/app/schema.generated.sql")
    if bundled.is_file():
        return bundled.read_text(encoding="utf-8")
    return run(
        (
            executable,
            "-m",
            "prisma",
            "migrate",
            "diff",
            "--from-empty",
            "--to-schema-datamodel",
            "schema.prisma",
            "--script",
        ),
        capture_output=True,
        check=True,
        text=True,
        timeout=60,
    ).stdout


@asynccontextmanager
async def native_key_postgres(
    monkeypatch: pytest.MonkeyPatch,
    master_key: str,
    row_factory: AsyncRowFactory[_Row],
    *,
    include_daswork_schema: bool = True,
    auth_cache: UserApiKeyCache | None = None,
) -> AsyncGenerator[tuple[AsyncConnection[_Row], Database, UserApiKeyCache]]:
    dsn: Final = environ.get("DASWORK_TEST_DATABASE_URL")
    if not dsn:
        pytest.skip("PostgreSQL is required for native key management")

    schema: Final = f"key_management_test_{uuid4().hex}"
    namespace: Final = sql.Identifier(schema)
    parsed: Final = urlsplit(dsn)
    options: Final = tuple(
        (name, value) for name, value in parse_qsl(parsed.query, keep_blank_values=True) if name != "schema"
    )
    database_url: Final = urlunsplit(parsed._replace(query=urlencode((*options, ("schema", schema)))))
    ddl: Final = _schema_ddl()
    cache: Final = auth_cache if auth_cache is not None else UserApiKeyCache()
    with monkeypatch.context() as native_settings:
        native_settings.setenv("DATABASE_URL", database_url)
        native_settings.delenv("DATABASE_URL_READ_REPLICA", raising=False)
        native_settings.setattr(proxy_server, "master_key", master_key)
        native_settings.setattr(proxy_server, "general_settings", {})
        native_settings.setattr(proxy_server, "user_api_key_cache", cache)

        async with await AsyncConnection[_Row].connect(dsn, autocommit=True, row_factory=row_factory) as connection:
            await connection.execute(sql.SQL("CREATE SCHEMA {}").format(namespace))
            try:
                await connection.execute(sql.SQL("SET search_path TO {}").format(namespace))
                await connection.execute(sql.SQL(ddl), prepare=False)  # pyright: ignore[reportArgumentType]  # generated DDL
                if include_daswork_schema:
                    extension: Final = files("daswork_enterprise").joinpath("schema.sql").read_text(encoding="utf-8")
                    await connection.execute(sql.SQL(extension), prepare=False)  # pyright: ignore[reportArgumentType]  # static migration
                prisma: Final = PrismaClient(database_url, proxy_server.proxy_logging_obj)
                native_settings.setattr(proxy_server, "prisma_client", prisma)
                await prisma.writer_db.connect()
                database: Final = await Database.open(prisma)
                try:
                    yield connection, database, cache
                finally:
                    await database.aclose()
            finally:
                await connection.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(namespace))
