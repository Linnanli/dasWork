import asyncio
from typing import Final

import anyio
import pytest

from daswork_enterprise.batching import Batcher


@pytest.mark.asyncio
@pytest.mark.parametrize("during_query", (False, True))
@pytest.mark.parametrize("query_fails", (False, True))
async def test_direct_leader_cancellation_preserves_the_batch(during_query: bool, query_fails: bool) -> None:
    started: Final = anyio.Event()
    respond: Final = anyio.Event()
    calls: Final = list[tuple[str, ...]]()

    async def query(items: tuple[str, ...]) -> tuple[str, ...]:
        calls.append(items)
        if items[0] == "leader":
            started.set()
            await respond.wait()
            if query_fails:
                raise ValueError("database query failed")
        return items

    batcher: Final = Batcher(query, 1, 2)
    with anyio.fail_after(3):
        leader: Final = asyncio.create_task(batcher.submit("leader"))
        await anyio.sleep(0)
        if not during_query:
            leader.cancel()
            await anyio.sleep(0)
        follower: Final = asyncio.create_task(batcher.submit("follower"))
        if during_query:
            await started.wait()
            leader.cancel()
            await anyio.sleep(0)
        respond.set()
        with pytest.raises(asyncio.CancelledError):
            await leader
        if query_fails:
            with pytest.raises(ValueError, match="database query failed"):
                await follower
        else:
            assert await follower == ("leader", "follower")
        assert await batcher.submit("next") == ("next",)

    assert calls == [("leader", "follower"), ("next",)]


@pytest.mark.asyncio
@pytest.mark.parametrize("leader", (False, True))
async def test_provisional_cancellation_keeps_other_batch_items(leader: bool) -> None:
    calls: Final = list[tuple[str, ...]]()
    accepted: Final = anyio.Event()

    async def query(items: tuple[str, ...]) -> tuple[str, ...]:
        calls.append(items)
        return items

    def accept() -> bool:
        accepted.set()
        return True

    batcher: Final = Batcher(query, 0.05, 3)
    with anyio.fail_after(2):
        if leader:
            provisional = asyncio.create_task(  # rebind-ok: set once in this branch
                batcher.submit_provisional("timeout", accept)
            )
            await anyio.sleep(0)
            durable = asyncio.create_task(batcher.submit("durable"))  # rebind-ok: set once per branch
        else:
            durable = asyncio.create_task(batcher.submit("durable"))  # rebind-ok: set once per branch
            await anyio.sleep(0)
            provisional = asyncio.create_task(  # rebind-ok: set once in this branch
                batcher.submit_provisional("timeout", accept)
            )
        await anyio.sleep(0)
        provisional.cancel()
        with pytest.raises(asyncio.CancelledError):
            await provisional
        assert await durable == ("durable",)
    assert calls == [("durable",)] and not accepted.is_set()


@pytest.mark.asyncio
@pytest.mark.parametrize("query_fails", (False, True))
async def test_provisional_cancellation_after_acceptance_finishes_write(query_fails: bool) -> None:
    accepted: Final = anyio.Event()
    started: Final = anyio.Event()
    release: Final = anyio.Event()

    async def query(items: tuple[str, ...]) -> tuple[str, ...]:
        assert items == ("timeout",) and accepted.is_set()
        started.set()
        await release.wait()
        if query_fails:
            raise ValueError("database query failed")
        return items

    def accept() -> bool:
        accepted.set()
        return True

    batcher: Final = Batcher(query, 1, 1)
    with anyio.fail_after(2):
        provisional: Final = asyncio.create_task(batcher.submit_provisional("timeout", accept))
        await started.wait()
        provisional.cancel()
        await anyio.sleep(0)
        release.set()
        if query_fails:
            with pytest.raises(ValueError, match="database query failed"):
                await provisional
        else:
            assert await provisional
