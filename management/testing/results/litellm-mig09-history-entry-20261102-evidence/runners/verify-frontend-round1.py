from pathlib import Path
import os,subprocess,time,json
root=Path('/Users/nallylin/Documents/code/dasCowork');o=root/'management/testing/results/litellm-mig09-history-entry-20261102-evidence'
checks=[('frontend-unit',['./node_modules/.bin/playwright','test','--config=tests/unit/playwright.config.ts','native-logs.spec.ts']),('frontend-test-types',['./node_modules/.bin/tsc','-p','tests/tsconfig.json']),('frontend-test-lint',['./node_modules/.bin/oxlint','tests/e2e/ai-scoped-log-history-native.spec.ts','tests/e2e/native-log-history-entry.spec.ts','tests/e2e/person-ai-read.spec.ts','tests/e2e/user-management.spec.ts']),('frontend-app-lint',['./node_modules/.bin/oxlint','src','config','vite.config.ts']),('frontend-app-types',['./node_modules/.bin/tsc','--noEmit']),('frontend-build',['./node_modules/.bin/max','build'])]
for name,cmd in checks:
 meta=o/(name+'-round1-meta.json');assert not meta.exists();t=time.monotonic()
 with (o/(name+'-round1.log')).open('wb') as f:code=subprocess.call(cmd,cwd=root/'management/frontend',env={**os.environ,'UMI_ENV':'production' if name=='frontend-build' else 'development','BABEL_POLYFILL':'none'},stdout=f,stderr=subprocess.STDOUT)
 v={'command':cmd,'exitCode':code,'elapsedSeconds':round(time.monotonic()-t,2)};meta.write_text(json.dumps(v,indent=2)+'\n');print(name,v,flush=True)
 if code:print((o/(name+'-round1.log')).read_text()[-3000:]);break
