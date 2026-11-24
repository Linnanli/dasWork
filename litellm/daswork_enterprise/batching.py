from collections.abc import Awaitable, Callable
from dataclasses import dataclass
from typing import Final, Generic, TypeVar

import anyio
from anyio.lowlevel import checkpoint_if_cancelled

T = TypeVar("T")  # rebind-ok: TypeVar declarations cannot have a variable annotation.
R = TypeVar("R")  # rebind-ok: TypeVar declarations cannot have a variable annotation.


@dataclass(frozen=True, slots=True)
class BatchResult(Generic[R]):
    value: R


@dataclass(frozen=True, slots=True)
class Submission(Generic[T]):
    item: T
    accept: Callable[[], bool] | None


class Batch(Generic[T, R]):
    def __init__(self) -> None:
        self.items: Final = list[Submission[T]]()
        self.full: Final = anyio.Event()
        self.done: Final = anyio.Event()
        self.result: BatchResult[R] | Exception | None = None


class Batcher(Generic[T, R]):
    def __init__(self, execute: Callable[[tuple[T, ...]], Awaitable[R]], delay: float, size: int) -> None:
        self.execute = execute
        self.delay = delay
        self.size = size
        self.open: Batch[T, R] | None = None

    def _join(self, item: T, accept: Callable[[], bool] | None = None) -> tuple[Batch[T, R], bool]:
        leader: Final = self.open is None
        batch: Final = self.open or Batch[T, R]()
        self.open = batch
        batch.items.append(Submission(item, accept))
        if len(batch.items) == self.size:
            self.seal(batch)
            batch.full.set()
        return batch, leader

    async def submit(self, item: T) -> R:
        batch, leader = self._join(item)
        if leader:
            with anyio.CancelScope(shield=True):
                async with anyio.create_task_group() as tasks:
                    tasks.start_soon(self._run_batch, batch)
        else:
            await batch.done.wait()
        return self._result(batch)

    async def submit_provisional(self, item: T, accept: Callable[[], bool]) -> bool:
        """Allow the caller to cancel until this batch starts executing."""
        caller: Final = anyio.get_current_task()
        abandoned: Final = anyio.Event()
        accepted = False  # rebind-ok: set by the worker at the flush boundary

        def accept_if_waiting() -> bool:
            nonlocal accepted
            if abandoned.is_set() or caller.has_pending_cancellation():
                return False
            accepted = accept()  # rebind-ok: record the writer acceptance before running the batch
            return accepted

        batch, leader = self._join(item, accept_if_waiting)

        async def wait_for_write() -> None:
            try:
                await batch.done.wait()
            except anyio.get_cancelled_exc_class():
                abandoned.set()
                if not accepted:
                    raise
                with anyio.CancelScope(shield=True):
                    await batch.done.wait()

        if leader:
            async with anyio.create_task_group() as tasks:
                tasks.start_soon(self._run_batch, batch)
                try:
                    await wait_for_write()
                finally:
                    # After acceptance the caller needs the writer's result for recovery.
                    tasks.cancel_scope.shield = accepted
        else:
            await wait_for_write()
        if accepted:
            _ = self._result(batch)
        else:
            await checkpoint_if_cancelled()
        return accepted

    def _result(self, batch: Batch[T, R]) -> R:
        result: Final = batch.result
        if isinstance(result, BatchResult):
            return result.value
        if isinstance(result, Exception):
            raise result
        raise RuntimeError("Batch ended without a result")

    async def _run_batch(self, batch: Batch[T, R]) -> None:
        # The leading request can be cancelled directly by asyncio while followers still need the result.
        with anyio.CancelScope(shield=True):
            with anyio.move_on_after(self.delay):
                await batch.full.wait()
            self.seal(batch)
            try:
                items: Final = tuple(part.item for part in batch.items if part.accept is None or part.accept())
                if items:
                    batch.result = BatchResult(await self.execute(items))  # rebind-ok: shared batch result
            except Exception as error:  # noqa: BLE001  # Forward the SQL failure to every caller in the batch.
                batch.result = error  # rebind-ok: publish the shared failure before waking waiters
            finally:
                batch.done.set()

    def seal(self, batch: Batch[T, R]) -> None:
        if self.open is batch:
            self.open = None
