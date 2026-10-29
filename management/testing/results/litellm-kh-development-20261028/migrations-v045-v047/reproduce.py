import datetime, hashlib, json, os, pathlib, secrets, shutil, subprocess, tempfile
repo=pathlib.Path('/Users/nallylin/Documents/code/dasCowork')
source=repo/'management/database/enterprise'
root=repo/'management/testing/results/litellm-kh-development-20261028/migrations-v045-v047'
root.mkdir(exist_ok=False)
report={'startedAt':datetime.datetime.now(datetime.timezone.utc).isoformat(),'scope':'ISOLATED_POSTGRES_REAL_MIGRATION_RUNNER_REPEAT_AND_LATE_DDL_ROLLBACK','results':[],'paidProviderCalls':0}
name='daswork-kh-migrations-'+secrets.token_hex(4)
pwd=secrets.token_hex(24)
def call(args,check=True):
 r=subprocess.run(args,text=True,stdout=subprocess.PIPE,stderr=subprocess.PIPE)
 if check and r.returncode:raise RuntimeError('Command failed: '+args[0]+' '+r.stderr[-2000:])
 return r
try:
 call(['docker','run','-d','--name',name,'--label','daswork.local-acceptance=kh-migrations','-e','POSTGRES_USER=kh','-e','POSTGRES_PASSWORD='+pwd,'-e','POSTGRES_DB=base','postgres:17-alpine'])
 import time
 for _ in range(80):
  if call(['docker','exec',name,'pg_isready','-U','kh'],False).returncode==0:break
  time.sleep(.25)
 else:raise RuntimeError('PG not ready')
 def sql(db,text):return call(['docker','exec',name,'psql','-X','-At','-v','ON_ERROR_STOP=1','-U','kh','-d',db,'-c',text]).stdout.strip()
 def snapshot(db):
  schema=call(['docker','exec',name,'pg_dump','-U','kh','-d',db,'--schema-only','--no-owner','--no-privileges']).stdout
  schema='\n'.join(line for line in schema.splitlines() if not line.startswith(('\\restrict','\\unrestrict')))
  return hashlib.sha256(schema.encode()).hexdigest(),sql(db,"select string_agg(version||'|'||checksum||'|'||applied_at::text,E'\\n' order by version) from enterprise_schema_history"),sql(db,'select row_to_json(e)::text from enterprise_instance e')
 def bundle(version,broken=False):
  target=pathlib.Path(tempfile.mkdtemp(prefix='kh-migrations-'))
  shutil.copy2(source/'migrate.sh',target/'migrate.sh');(target/'migrations').mkdir()
  for f in sorted((source/'migrations').glob('V*__*.sql')):
   if int(f.name[1:4])<=version:
    dest=target/'migrations'/f.name;shutil.copy2(f,dest)
    if broken and int(f.name[1:4])==version:
     with dest.open('a') as stream:stream.write('\n-- Explicit acceptance fault after every real DDL statement.\nselect 1/0;\n')
  path='/tmp/'+target.name
  call(['docker','cp',str(target),name+':'+path]);shutil.rmtree(target)
  return path
 def migrate(db,path):
  return call(['docker','exec','-e','POSTGRES_USER=kh','-e','POSTGRES_PASSWORD='+pwd,'-e','POSTGRES_HOST=/var/run/postgresql','-e','POSTGRES_DB='+db,name,'bash',path+'/migrate.sh'],False)
 baseline=bundle(44);r=migrate('base',baseline);assert r.returncode==0,r.stderr
 for version in (45,46,47):
  before=snapshot('base');db='rollback'+str(version)
  call(['docker','exec',name,'createdb','-U','kh','-T','base',db])
  broken=bundle(version,True);failed=migrate(db,broken)
  (root/f'v{version}-late-failure.log').write_text(failed.stdout+failed.stderr)
  assert failed.returncode!=0
  assert snapshot(db)==before,'DDL or original records survived failed transaction'
  valid=bundle(version);ok=migrate('base',valid)
  (root/f'v{version}-apply.log').write_text(ok.stdout+ok.stderr)
  assert ok.returncode==0,ok.stderr
  applied=snapshot('base');repeat=migrate('base',valid)
  assert repeat.returncode==0
  assert snapshot('base')==applied
  assert sql('base','select count(*) from enterprise_schema_history')==str(version)
  assert applied[1].splitlines()[:version-1]==before[1].splitlines()
  assert applied[2]==before[2]
  report['results'].append({'migration':f'V{version:03}','upgradePassed':True,'repeatNoChanges':True,'lateDdlRollbackExactSchemaAndOriginalRecords':True,'priorHistoryAndInstanceUnchanged':True,'schemaSha256':applied[0]})
 report['status']='PASSED'
except BaseException as exc:
 report['status']='FAILED';report['failure']=str(exc);raise
finally:
 removed=call(['docker','rm','-f','-v',name],False)
 report['resourcesClosed']=removed.returncode==0
 report['finishedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat()
 (root/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
 shutil.copy2(__file__,root/'reproduce.py')
 print(json.dumps(report,ensure_ascii=False),flush=True)
