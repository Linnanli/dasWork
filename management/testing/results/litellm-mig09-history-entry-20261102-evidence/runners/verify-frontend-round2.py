from pathlib import Path
import os,subprocess,time,json
root=Path('/Users/nallylin/Documents/code/dasCowork');o=root/'management/testing/results/litellm-mig09-history-entry-20261102-evidence'
checks=[('frontend-app-lint',['./node_modules/.bin/oxlint','src','config','vite.config.ts']),('frontend-app-types',['./node_modules/.bin/tsc','--noEmit']),('frontend-build',['./node_modules/.bin/max','build'])]
for name,cmd in checks:
 meta=o/(name+'-round2-meta.json');assert not meta.exists();t=time.monotonic()
 with (o/(name+'-round2.log')).open('wb') as f:code=subprocess.call(cmd,cwd=root/'management/frontend',env={**os.environ,'UMI_ENV':'production' if name=='frontend-build' else 'development','BABEL_POLYFILL':'none'},stdout=f,stderr=subprocess.STDOUT)
 v={'command':cmd,'exitCode':code,'elapsedSeconds':round(time.monotonic()-t,2)};meta.write_text(json.dumps(v,indent=2)+'\n');print(name,v,flush=True)
 if code:print((o/(name+'-round2.log')).read_text()[-3000:]);break
