from pathlib import Path
import json,subprocess,sys,time,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig12-goal-steer-20261103-evidence'
number,name=sys.argv[1:]
command=json.loads((out/f'{name}-round2-meta.json').read_text())['command']
meta=out/f'{name}-round{number}-meta.json';assert not meta.exists()
t=time.monotonic()
with (out/f'{name}-round{number}.log').open('wb') as log:
 r=subprocess.run(command,cwd=root if name=='python-syntax' else root/'management/frontend',stdout=log,stderr=subprocess.STDOUT)
meta.write_text(json.dumps({'command':command,'exitCode':r.returncode,'elapsedSeconds':round(time.monotonic()-t,2)},indent=2)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(meta.read_text());sys.exit(r.returncode)
