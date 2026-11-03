from pathlib import Path
import subprocess,time,json,os
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig09-scoped-history-20261102-evidence'
checks=[('frontend-test-types',['./node_modules/.bin/tsc','-p','tests/tsconfig.json']),('frontend-test-lint',['./node_modules/.bin/oxlint','tests/fixtures/native-log-writer.ts','tests/e2e/person-ai-read.spec.ts','tests/e2e/ai-scoped-log-history-native.spec.ts']),('frontend-app-lint',['./node_modules/.bin/oxlint','src','config','vite.config.ts']),('frontend-app-types',['./node_modules/.bin/tsc','--noEmit']),('frontend-build',['./node_modules/.bin/max','build'])]
for name,cmd in checks:
 t=time.monotonic()
 with (out/(name+'-round3.log')).open('wb') as f:code=subprocess.call(cmd,cwd=root/'management/frontend',env={**os.environ,'UMI_ENV':'production' if name=='frontend-build' else 'development','BABEL_POLYFILL':'none'},stdout=f,stderr=subprocess.STDOUT)
 meta={'command':cmd,'exitCode':code,'elapsedSeconds':round(time.monotonic()-t,2)};(out/(name+'-round3-meta.json')).write_text(json.dumps(meta,indent=2)+'\n');print(name,meta,flush=True)
 if code:print((out/(name+'-round3.log')).read_text()[-3000:]);break
