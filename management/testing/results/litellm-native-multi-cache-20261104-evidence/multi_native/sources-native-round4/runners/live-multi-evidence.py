from pathlib import Path
import hashlib, json, subprocess, sys, time

root = Path(__file__).resolve().parents[5]
out = root/'management/testing/results/litellm-native-multi-cache-20261104-evidence'
label, round_number = sys.argv[1:]
assert len(label) == 8 and all(c in '0123456789abcdef' for c in label) and round_number.isdigit()
target = out/'multi_native'/('native-round'+round_number+'-live')
target.mkdir()
names = ['native-multi-route.json', 'native-multi-gateway-events.jsonl', 'primary-cache-state.json',
         'peer-cache-state.json', 'primary-cache-events.jsonl', 'peer-cache-events.jsonl']
seen = {}
started = time.monotonic()
observations = []
while time.monotonic()-started < 700:
    result = subprocess.run(['docker','ps','-aq','--filter','label=com.daswork.test-run='+label],capture_output=True,text=True,timeout=10)
    ids = result.stdout.split()
    try:
        if ids:
            rows = json.loads(subprocess.check_output(['docker','inspect',*ids],text=True,timeout=10))
            states = {row['Config']['Labels']['com.docker.compose.service']:
                      {'id':row['Id'],'image':row['Image'],'running':row['State']['Running'],
                       'health':row['State'].get('Health',{}).get('Status')} for row in rows}
            if not observations or states != observations[-1]['states']:
                observations.append({'elapsedSeconds':round(time.monotonic()-started,2),'states':states})
                (target/'container-observations.json').write_text(json.dumps(observations,indent=2)+'\n')
            for row in rows:
                for mount in row['Mounts']:
                    if mount['Destination'] != '/test-native-faults': continue
                    folder = Path(mount['Source'])
                    assert folder.name == 'session-faults' and folder.parent.name.startswith('daswork-native-browser-')
                    for name in names:
                        path = folder/name
                        if not path.is_file(): continue
                        data = path.read_bytes()
                        digest = hashlib.sha256(data).hexdigest()
                        if seen.get(name) != digest:
                            (target/name).write_bytes(data)
                            seen[name] = digest
        meta = out/'multi_native'/('native-round'+round_number+'-meta.json')
        if meta.exists() and json.loads(meta.read_text()).get('state') == 'FINISHED': break
    except (FileNotFoundError, subprocess.CalledProcessError, subprocess.TimeoutExpired) as error:
        with (target/'observer-errors.jsonl').open('a') as file:
            file.write(json.dumps({'elapsedSeconds':round(time.monotonic()-started,2),'class':type(error).__name__})+'\n')
    time.sleep(2)
(target/'completion.json').write_text(json.dumps({'elapsedSeconds':round(time.monotonic()-started,2),
    'capturedFiles':seen,'terminalMetadataObserved':meta.exists() and json.loads(meta.read_text()).get('state')=='FINISHED'},indent=2)+'\n')
print(json.dumps({'capturedFiles':len(seen),'terminalMetadataObserved':meta.exists() and json.loads(meta.read_text()).get('state')=='FINISHED'}))
