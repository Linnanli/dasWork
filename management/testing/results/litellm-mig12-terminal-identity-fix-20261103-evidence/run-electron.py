from pathlib import Path
import subprocess,json,time
root=Path(__file__).resolve().parents[4];out=Path(__file__).resolve().parent
cmd=['./node_modules/.bin/playwright','test','tests/e2e/app-tools-host.e2e.ts','tests/e2e/right-workspace.e2e.ts','--workers=1','--retries=0','--output='+str(out/'electron')]
start=time.monotonic()
with (out/'electron.log').open('wb') as log:
 r=subprocess.run(cmd,cwd=root/'desktop-app',stdout=log,stderr=subprocess.STDOUT)
(out/'electron-meta.json').write_text(json.dumps(dict(command=cmd,exitCode=r.returncode,elapsedSeconds=round(time.monotonic()-start,2)),indent=2)+'\n')
print(json.dumps(dict(exitCode=r.returncode,elapsedSeconds=round(time.monotonic()-start,2))))
raise SystemExit(r.returncode)
