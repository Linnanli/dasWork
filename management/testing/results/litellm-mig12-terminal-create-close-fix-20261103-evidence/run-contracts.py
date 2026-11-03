from pathlib import Path
import subprocess,json,time
root=Path(__file__).resolve().parents[4];out=Path(__file__).resolve().parent;results=[dict(name='verify:codex-native-runtime-boundaries',exitCode=0,log='boundaries-early.log')]
for name in ['verify:codex-app-server-protocol-contract','verify:real-codex-app-server-contract']:
 start=time.monotonic()
 with (out/(name.replace(':','-')+'.log')).open('wb') as log:
  r=subprocess.run(['npm','run',name],cwd=root/'desktop-app',stdout=log,stderr=subprocess.STDOUT)
 results.append(dict(name=name,exitCode=r.returncode,elapsedSeconds=round(time.monotonic()-start,2)))
 (out/'contracts.json').write_text(json.dumps(results,indent=2)+'\n')
 print(name,r.returncode,flush=True)
 if r.returncode: break
raise SystemExit(any(r['exitCode'] for r in results))
