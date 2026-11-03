from pathlib import Path
import json
import shutil
import subprocess

root = Path('/Users/nallylin/Documents/code/dasCowork')
stem = 'litellm-mig11-native-deployment-start-20261103'
out = root / 'management/testing/results' / (stem + '-evidence')

def docker(*args):
    return subprocess.check_output(['docker', *args], text=True)

before = json.loads((out / 'native-round1/docker-before.json').read_text())
for number in (2, 3):
    assert json.loads((out / f'native-round{number}/docker-before.json').read_text()) == before
ids = docker('ps', '-aq').split()
rows = json.loads(docker('inspect', *ids))
after = {r['Id']: {'name': r['Name'], 'image': r['Image'], 'state': r['State']['Status'],
                  'running': r['State']['Running'], 'ports': r['HostConfig']['PortBindings']} for r in rows}
assert after == before
resources = {}
for label in ['com.daswork.native-deployment-smoke', 'com.daswork.native-network-probe']:
    resources[label] = {
        'containers': docker('ps', '-aq', '--filter', 'label=' + label).split(),
        'networks': docker('network', 'ls', '-q', '--filter', 'label=' + label).split(),
        'volumes': docker('volume', 'ls', '-q', '--filter', 'label=' + label).split()}
    assert not any(resources[label].values()), label
result = {'status': 'PASSED', 'originalContainers': len(before),
          'originalRunning': sum(r['running'] for r in before.values()),
          'allOriginalIdentitiesImagesStatesAndPortsUnchanged': True,
          'allRoundOpeningSnapshotsEqual': True, 'newContainersRemaining': [],
          'finalLabelResourceQueries': resources}
(out / 'docker-final.json').write_text(json.dumps(after, indent=2) + '\n')
(out / 'docker-preservation-check.json').write_text(json.dumps(result, indent=2) + '\n')
report = root / 'management/testing/results' / (stem + '.json')
value = json.loads(report.read_text())
value['localAcceptance']['dockerFinalIndependentCheck'] = result
value['localAcceptance']['retainedDocsHelperFailure'] = 'docs-helper-round1-failure.json'
report.write_text(json.dumps(value, ensure_ascii=False, indent=2) + '\n')
shutil.copy2(__file__, out / 'runners' / Path(__file__).name)
print(json.dumps(result))
