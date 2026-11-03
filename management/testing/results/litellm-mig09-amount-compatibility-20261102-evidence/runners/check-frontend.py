from pathlib import Path
import subprocess,time,json,os
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig09-amount-compatibility-20261102-evidence'
checks=[('frontend-test-types',['./node_modules/.bin/tsc','-p','tests/tsconfig.json']),('frontend-test-lint',['./node_modules/.bin/oxlint','tests/unit/native-amount.spec.ts','tests/unit/nativeAmountModule.ts','tests/unit/native-usage-metrics.spec.ts','tests/unit/native-usage-breakdowns.spec.ts','tests/unit/native-department-usage.spec.ts','tests/unit/native-logs.spec.ts','tests/unit/native-usage-csv.spec.ts','tests/fixtures/native-daily-writer.ts']),('frontend-app-lint',['./node_modules/.bin/oxlint','src','config','vite.config.ts']),('frontend-setup',['./node_modules/.bin/max','setup']),('frontend-app-types',['./node_modules/.bin/tsc','--noEmit']),('frontend-build',['./node_modules/.bin/max','build'])]
for name,cmd in checks:
 assert not (out/(name+'-round3.log')).exists();t=time.monotonic()
 with (out/(name+'-round3.log')).open('wb') as log:code=subprocess.call(cmd,cwd=root/'management/frontend',env={**os.environ,'UMI_ENV':'production' if name=='frontend-build' else 'development','BABEL_POLYFILL':'none'},stdout=log,stderr=subprocess.STDOUT)
 r={'command':cmd,'exitCode':code,'elapsedSeconds':round(time.monotonic()-t,2)};(out/(name+'-round3-meta.json')).write_text(json.dumps(r,indent=2)+'\n');print(name,r,flush=True)
 if code:print((out/(name+'-round3.log')).read_text()[-2200:],flush=True);break
