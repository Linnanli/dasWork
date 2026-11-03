from pathlib import Path
import subprocess,time,json
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-grant-refresh-20261102-evidence'
for name,command in [('test-types',['./node_modules/.bin/tsc','-p','tests/tsconfig.json']),('test-lint',['./node_modules/.bin/oxlint','tests/e2e/desktop-native-session.spec.ts'])]:
 p=out/f'{name}-round3-meta.json';assert not p.exists();started=time.monotonic()
 with (out/f'{name}-round3.log').open('wb') as log:result=subprocess.run(command,cwd=root/'management/frontend',stdout=log,stderr=subprocess.STDOUT)
 meta={'command':command,'exitCode':result.returncode,'elapsedSeconds':round(time.monotonic()-started,2)};p.write_text(json.dumps(meta,indent=2)+'\n');print(json.dumps({'name':name,**meta}),flush=True);assert result.returncode==0
