from pathlib import Path
import subprocess,json,time
root=Path(__file__).resolve().parents[4]
out=Path(__file__).resolve().parent
checks=[('test-full-bounded', ['./node_modules/.bin/vitest', 'run', '--maxWorkers=2'], 'desktop-app'), ('test:release-contract', ['npm', 'run', 'test:release-contract'], 'desktop-app'), ('test:reference-analysis', ['npm', 'run', 'test:reference-analysis'], 'desktop-app'), ('test:codex-verifiers', ['npm', 'run', 'test:codex-verifiers'], 'desktop-app'), ('build', ['npm', 'run', 'build'], 'desktop-app')]
results=[row for row in json.loads((out/'first-host-checks.json').read_text()) if row['exitCode']==0]
for name,command,cwd in checks:
 start=time.monotonic()
 with (out/(('test' if name=='test-full-bounded' else name.replace(':','-'))+'.log')).open('wb') as log:
  r=subprocess.run(command,cwd=root/cwd,stdout=log,stderr=subprocess.STDOUT)
 results.append(dict(name=name,command=command,cwd=cwd,exitCode=r.returncode,elapsedSeconds=round(time.monotonic()-start,2)))
 (out/'checks.json').write_text(json.dumps(results,indent=2)+'\n')
 print(name,r.returncode,flush=True)
 if r.returncode: break
raise SystemExit(any(r['exitCode'] for r in results))
