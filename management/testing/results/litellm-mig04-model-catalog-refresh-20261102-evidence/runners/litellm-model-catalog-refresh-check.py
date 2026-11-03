from pathlib import Path
import subprocess,time,json,sys,os
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig04-model-catalog-refresh-20261102-evidence'
name,cwd,*cmd=sys.argv[1:];assert not (out/(name+'-meta.json')).exists()
meta={'command':cmd,'cwd':cwd,'state':'RUNNING'};(out/(name+'-meta.json')).write_text(json.dumps(meta,indent=2)+'\n');start=time.monotonic()
with (out/(name+'.log')).open('w') as f:r=subprocess.run(cmd,cwd=root/cwd,stdout=f,stderr=subprocess.STDOUT,env=os.environ)
meta.update(state='FINISHED',exitCode=r.returncode,seconds=round(time.monotonic()-start,2));(out/(name+'-meta.json')).write_text(json.dumps(meta,indent=2)+'\n');print(json.dumps(meta));print((out/(name+'.log')).read_text()[-3500:]);sys.exit(r.returncode)
