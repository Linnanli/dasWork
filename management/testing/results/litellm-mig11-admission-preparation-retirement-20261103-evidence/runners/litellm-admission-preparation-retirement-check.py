from pathlib import Path
import subprocess,time,json,sys,os,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-admission-preparation-retirement-20261103-evidence'
name,*cmd=sys.argv[1:];assert not (out/(name+'-meta.json')).exists()
(out/'runners').mkdir(exist_ok=True);shutil.copy2(__file__,out/'runners'/Path(__file__).name)
reports=root/'management/backend/ruoyi-admin/target'
meta={'command':cmd,'cwd':'management/backend','state':'RUNNING'};(out/(name+'-meta.json')).write_text(json.dumps(meta,indent=2)+'\n');start=time.monotonic();stamp=time.time()
env=os.environ.copy();env['PATH']=env['PATH']+':/usr/local/bin'
with (out/(name+'.log')).open('w') as f:r=subprocess.run(cmd,cwd=root/'management/backend',stdout=f,stderr=subprocess.STDOUT,env=env)
copied=[]
for directory in ['surefire-reports','failsafe-reports']:
    src=reports/directory
    if src.is_dir():
        for p in sorted(src.iterdir()):
            if p.is_file() and p.stat().st_mtime>=stamp:
                dest=out/name/directory/p.name;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(p,dest);copied.append(str(dest.relative_to(out)))
meta.update(state='FINISHED',exitCode=r.returncode,seconds=round(time.monotonic()-start,2),copiedReports=copied);(out/(name+'-meta.json')).write_text(json.dumps(meta,indent=2)+'\n');print(json.dumps({k:v for k,v in meta.items() if k!='copiedReports'}));print((out/(name+'.log')).read_text()[-4000:]);sys.exit(r.returncode)
