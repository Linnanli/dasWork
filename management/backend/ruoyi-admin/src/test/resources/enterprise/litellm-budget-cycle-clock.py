"""Observe native scheduling or invoke the registered reset with an owned test clock."""
import asyncio
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import re
from unittest.mock import patch
from uuid import UUID
from zoneinfo import ZoneInfo


SOURCES = {
    'reset_budget_job': '98feeddbfcb047aaf257b5a1cc2888137cd22d9da63dfaf56c2ef6990cfdd684',
    'timezone_utils': '44caa7b7f1ac3abbcfb6dcbfbbee4471cdcf7d80f6278e4c8ea063ae713f7f89',
}


class BudgetCycleClockBoundary:
    def __init__(self, app):
        if (os.environ.get('DASWORK_NATIVE_BUDGET_CYCLE_TEST') != 'true'
                or os.environ.get('DASWORK_NATIVE_SESSION_CHAIN_TEST') != '1'
                or os.environ.get('DASWORK_NATIVE_CONTRACT_MOCK_LICENSE') != '1'):
            raise RuntimeError('Explicit owned budget cycle fixture required')
        self.app = app
        self.root = Path('/test-native-faults')
        self.calendar = os.environ.get('DASWORK_NATIVE_CALENDAR_TEST') == 'true'
        self.scheduled = os.environ.get('DASWORK_NATIVE_CALENDAR_SCENARIO') == 'SCHEDULED_BUDGET_CYCLE'
        self.redis_reset_gap = os.environ.get('DASWORK_NATIVE_BUDGET_RESET_GAP_TEST') == 'true'
        candidate_reset_sha = os.environ.get('DASWORK_NATIVE_CALENDAR_RESET_SOURCE_SHA256')
        if candidate_reset_sha and (
                not self.scheduled or self.redis_reset_gap or not re.fullmatch('[a-f0-9]{64}', candidate_reset_sha)):
            raise RuntimeError('Candidate reset source requires a valid SHA-256 and the owned schedule observation')
        self.scheduled_sources = SOURCES | ({'reset_budget_job': candidate_reset_sha} if candidate_reset_sha else {})
        if self.calendar and (os.environ.get('FAKETIME_TIMESTAMP_FILE') != '/test-calendar/current-time'
                              or os.environ.get('FAKETIME_DONT_FAKE_MONOTONIC') != '1'):
            raise RuntimeError('Explicit owned container clock required')
        if self.scheduled and not self.calendar:
            raise RuntimeError('Scheduled reset observation requires the owned calendar clock')
        if self.redis_reset_gap and not self.scheduled:
            raise RuntimeError('Reset gap requires the owned scheduled budget cycle')

    async def __call__(self, scope, receive, send):
        if scope['type'] != 'lifespan':
            return await self.app(scope, receive, send)
        task = None

        async def startup(message):
            nonlocal task
            if message['type'] == 'lifespan.startup.complete':
                if self.scheduled:
                    self.observe_schedule()
                else:
                    task = asyncio.create_task(self.watch())
            await send(message)

        try:
            await self.app(scope, receive, startup)
        finally:
            if task is not None:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)

    def observe_schedule(self):
        from apscheduler.events import EVENT_JOB_ERROR, EVENT_JOB_EXECUTED, EVENT_JOB_MISSED
        from litellm.proxy import proxy_server
        from litellm.proxy.common_utils import reset_budget_job, timezone_utils

        modules = {'reset_budget_job': reset_budget_job, 'timezone_utils': timezone_utils}
        for name, module in modules.items():
            if hashlib.sha256(Path(module.__file__).read_bytes()).hexdigest() != self.scheduled_sources[name]:
                raise RuntimeError('Unreviewed native reset source')
        job = proxy_server.scheduler.get_job('reset_budget_job')
        if job is None or not isinstance(job.func.__self__, reset_budget_job.ResetBudgetJob):
            raise RuntimeError('Real registered native reset job unavailable')
        reset = job.func.__self__
        settings = reset.reset_settings

        def publish(name, evidence):
            pending = self.root / (name + '.tmp')
            pending.write_text(json.dumps(evidence))
            pending.replace(self.root / name)

        def finished(event):
            if event.job_id != job.id:
                return
            publish('budget-scheduled-result.json', {
                'scheduledAt': event.scheduled_run_time.isoformat(),
                'observedAt': datetime.now(timezone.utc).isoformat(),
                'state': {EVENT_JOB_EXECUTED: 'EXECUTED', EVENT_JOB_MISSED: 'MISSED', EVENT_JOB_ERROR: 'FAILED'}[event.code]
            })

        if self.redis_reset_gap:
            invalidate = reset._invalidate_budget_cascade_caches
            release = self.root / 'budget-reset-before-redis.release'

            async def gated_invalidation(cascade):
                tag_count = sum(key.startswith('spend:tag:') for key, _ in cascade.counter_resets)
                if not tag_count:
                    return await invalidate(cascade)
                # The pinned native job invokes this method after its transaction commits.
                reset._invalidate_budget_cascade_caches = invalidate
                publish('budget-reset-before-redis.json', {
                    'tagCounters': tag_count, 'observedAt': datetime.now(timezone.utc).isoformat(),
                })
                try:
                    async with asyncio.timeout(85):
                        while not release.is_file():
                            await asyncio.sleep(0.05)
                finally:
                    await invalidate(cascade)

            reset._invalidate_budget_cascade_caches = gated_invalidation

        next_run = job.next_run_time
        following_run = job.trigger.get_next_fire_time(next_run, next_run)
        if following_run is None:
            raise RuntimeError('Native reset job has no recurring trigger')
        proxy_server.scheduler.add_listener(finished, EVENT_JOB_EXECUTED | EVENT_JOB_MISSED | EVENT_JOB_ERROR)
        publish('budget-schedule.json', {'jobId': job.id, 'intervalSeconds': (following_run - next_run).total_seconds(),
                'nextRun': next_run.isoformat(), 'observedAt': datetime.now(timezone.utc).isoformat(),
                'timezone': settings.timezone, 'resetTime': settings.reset_time_of_day.isoformat(),
                'podName': os.environ.get('POD_NAME'), 'nativeSources': self.scheduled_sources})

    async def watch(self):
        while True:
            marker = self.root / 'budget-cycle-tick.json'
            try:
                raw = marker.read_bytes()
            except FileNotFoundError:
                await asyncio.sleep(0.025)
                continue
            marker.unlink()
            if len(raw) > 1024:
                raise RuntimeError('Owned cycle command exceeded limit')
            request = json.loads(raw)
            if set(request) != {'id', 'phase', 'boundary'} or str(UUID(request['id'])) != request['id']:
                raise ValueError('Invalid owned cycle command')
            result = {'id': request['id'], 'phase': request['phase'], 'boundary': request['boundary'],
                      'clockScope': 'CONTAINER_REALTIME' if self.calendar else 'RESET_JOB_ONLY',
                      'realCalendarRollover': False, 'state': 'FAILED'}
            try:
                result.update(await self.tick(request))
                result['state'] = 'FINISHED'
            except Exception as failure:
                # No database, request body or credential-bearing exception text.
                result['failureClass'] = type(failure).__name__
                result['failureCheckpoint'] = self.checkpoint
                if self.clock_observation is not None:
                    result['clockObservation'] = self.clock_observation
            done = self.root / (request['id'] + '.budget-cycle-done')
            pending = done.with_suffix(done.suffix + '.tmp')
            pending.write_text(json.dumps(result))
            pending.replace(done)

    async def tick(self, request):
        self.checkpoint = 'IMPORT_NATIVE_RESET'
        self.clock_observation = None
        from litellm.proxy import proxy_server
        from litellm.proxy.common_utils import reset_budget_job, timezone_utils

        self.checkpoint = 'VALIDATE_BOUNDARY'
        boundary = datetime.fromisoformat(request['boundary'].replace('Z', '+00:00'))
        local = boundary.astimezone(ZoneInfo('Asia/Shanghai'))
        if (boundary.tzinfo is None or local.day != 1 or (local.hour, local.minute, local.second, local.microsecond) != (0, 0, 0, 0)
                or (not self.calendar and not timedelta(0) < boundary - datetime.now(timezone.utc) < timedelta(days=62))
                or request['phase'] not in ('BEFORE', 'AFTER')):
            raise ValueError('Only the owned upcoming Shanghai month boundary is allowed')
        modules = {'reset_budget_job': reset_budget_job, 'timezone_utils': timezone_utils}
        self.checkpoint = 'NATIVE_SOURCE_SHA'
        for name, module in modules.items():
            if hashlib.sha256(Path(module.__file__).read_bytes()).hexdigest() != SOURCES[name]:
                raise RuntimeError('Unreviewed native reset source')
        self.checkpoint = 'REGISTERED_JOB'
        scheduled = proxy_server.scheduler.get_job('reset_budget_job')
        if scheduled is None or not isinstance(scheduled.func.__self__, reset_budget_job.ResetBudgetJob):
            raise RuntimeError('Real registered native reset job unavailable')
        self.checkpoint = 'RESET_SETTINGS'
        settings = scheduled.func.__self__.reset_settings
        if settings.timezone != 'Asia/Shanghai' or settings.reset_time_of_day.isoformat() != '00:00:00':
            raise RuntimeError('Native reset settings differ from the owned contract')
        cutoff = boundary + timedelta(seconds=-1 if request['phase'] == 'BEFORE' else 1)
        self.checkpoint = 'WALL_CLOCK_PHASE'
        if self.calendar:
            # The pinned clock library caches integer realtime seconds. Wait for
            # this live process to observe the new file before invoking the job.
            # No native reset is attempted or retried while the guard is false.
            loop = asyncio.get_running_loop()
            started = loop.time()
            deadline = started + 5
            cutoff = datetime.now(timezone.utc)
            distance = (cutoff - boundary).total_seconds()
            matches_phase = lambda delta: (-3600 < delta < 0 if request['phase'] == 'BEFORE' else 0 <= delta < 600)
            while not matches_phase(distance) and loop.time() < deadline:
                await asyncio.sleep(0.05)
                cutoff = datetime.now(timezone.utc)
                distance = (cutoff - boundary).total_seconds()
            self.clock_observation = {'observedAt': cutoff.isoformat(), 'boundary': boundary.isoformat(),
                                      'distanceSeconds': distance, 'phaseWaitSeconds': loop.time() - started}
            if not matches_phase(distance):
                raise RuntimeError('Native wall clock differs from the owned calendar phase')

        class ResetClockMeta(type):
            def __instancecheck__(cls, value):
                # Prisma already materialized ordinary datetime rows before the tick.
                return isinstance(value, datetime)

        class ResetClock(datetime, metaclass=ResetClockMeta):
            @classmethod
            def now(cls, tz=None):
                return cutoff.astimezone(tz) if tz else cutoff.replace(tzinfo=None)

            @classmethod
            def utcnow(cls):
                return cutoff.replace(tzinfo=None)

        self.checkpoint = 'RESET_CLOCK_SEMANTICS'
        if (ResetClock.utcnow() != cutoff.replace(tzinfo=None)
                or not isinstance(datetime.now(timezone.utc), ResetClock)):
            raise RuntimeError('Owned reset clock does not preserve native datetime semantics')

        # Invoke the actual registered job with its live DB/cache/lease dependencies.
        # Calendar mode does not patch Python modules. All server wall clocks were
        # started before the month and keep running through one shared offset.
        proxy_server.scheduler.pause_job(scheduled.id)
        try:
            with ExitStack() as stack:
                if not self.calendar:
                    stack.enter_context(patch.object(reset_budget_job, 'datetime', ResetClock))
                    stack.enter_context(patch.object(timezone_utils, 'datetime', ResetClock))
                self.checkpoint = 'INVOKE_REGISTERED_JOB'
                await scheduled.func()
                self.checkpoint = 'COMPUTE_NEXT_RESET'
                next_reset = timezone_utils.compute_budget_reset_at('1mo', settings).isoformat()
        finally:
            # Keep only this reset job paused during the owned month jump; all
            # spend flush/writer jobs keep running. AFTER restores scheduling.
            if not self.calendar or request['phase'] == 'AFTER':
                proxy_server.scheduler.resume_job(scheduled.id)
        return {'cutoff': cutoff.isoformat(), 'nextReset': next_reset, 'jobId': scheduled.id,
                'nativeSources': SOURCES, 'timezone': settings.timezone, 'clockObservation': self.clock_observation}
