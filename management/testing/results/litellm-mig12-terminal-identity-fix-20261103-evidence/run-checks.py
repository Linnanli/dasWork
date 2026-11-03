from pathlib import Path
import subprocess,json,time
root=Path(__file__).resolve().parents[4]
out=Path(__file__).resolve().parent
checks=[('lint',['npm','run','lint'],'desktop-app'),('typecheck',['npm','run','typecheck'],'desktop-app'),('test',['npm','test'],'desktop-app'),('build',['./node_modules/.bin/electron-vite','build'],'desktop-app'),('management-test-typecheck',['./node_modules/.bin/tsc','-p','tests/tsconfig.json'],'management/frontend'),('management-fixture-lint',['./node_modules/.bin/eslint','tests/fixtures/native-host-tools.ts'],'management/frontend')]
results=[]
for name,command,cwd in checks:
 start=time.monotonic()
 with (out/(name+'.log')).open('wb') as log:
  r=subprocess.run(command,cwd=root/cwd,stdout=log,stderr=subprocess.STDOUT)
 results.append(dict(name=name,command=command,cwd=cwd,exitCode=r.returncode,elapsedSeconds=round(time.monotonic()-start,2)))
 (out/'checks.json').write_text(json.dumps(results,indent=2)+'\n')
 print(name,r.returncode,flush=True)
 if r.returncode: break
raise SystemExit(any(r['exitCode'] for r in results))
