from pathlib import Path
from datetime import datetime, timezone
import subprocess
import json

o = Path('/Users/nallylin/Documents/code/dasCowork/management/testing/results/litellm-mig09-day-boundary-20261102-evidence')
ids = subprocess.check_output(['docker', 'ps', '-q', '--filter', 'label=com.daswork.test-run=4da41102', '--filter', 'label=com.docker.compose.service=postgres'], text=True).splitlines()
assert len(ids) == 1, ids
query = """select coalesce(json_agg(json_build_object(
  'pid',pid,'state',state,'waitEventType',wait_event_type,'waitEvent',wait_event,
  'isReset',position('truncate enterprise_ai_native_permission_batch' in query)>0,
  'blockingPids',pg_blocking_pids(pid))), '[]'::json)
  from pg_stat_activity where datname=current_database() and backend_type='client backend' and pid<>pg_backend_pid()"""
raw = subprocess.check_output(['docker', 'exec', ids[0], 'psql', '-X', '-v', 'ON_ERROR_STOP=1', '-U', 'enterprise_test', '-d', 'enterprise_test', '-At', '-c', query], text=True, timeout=30)
value = {'hostObservedAt': datetime.now(timezone.utc).isoformat(), 'ownedContainerId': ids[0], 'queryMode': 'READ_ONLY_LOCK_METADATA_NO_QUERY_TEXT', 'excludesObserver': True, 'priorObservationNote': 'First snapshot included observer itself; its isReset flag matched the literal inside the observation query, not a reset transaction', 'activities': json.loads(raw), 'scope': 'Single snapshot only; does not establish the cause of prior round timeout'}
p = o / 'round3-business-lock-observation2.json'
assert not p.exists()
p.write_text(json.dumps(value, indent=2) + '\n')
print(json.dumps(value))
