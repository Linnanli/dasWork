from pathlib import Path
import subprocess,os,tempfile,json,re,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-native-deployment-wiring-20261103-evidence';work=Path(tempfile.mkdtemp(prefix='native-deployment-config-'));base=work/'base.env';native=work/'native.env';bundle=work/'deployment files';bundle.mkdir()
base_values={'ENTERPRISE_POSTGRES_PASSWORD':'test-pg-only','ENTERPRISE_REDIS_PASSWORD':'test-redis-only','ENTERPRISE_DELIVERY_REDIS_PASSWORD':'test-delivery-only','ENTERPRISE_DELIVERY_KEY':'dGVzdC1vbmx5','ENTERPRISE_JWT_SECRET':'test-jwt-only'}
values={'ENTERPRISE_AI_SETTLEMENT_CURRENCY':'CNY','ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS':'api.provider.example','ENTERPRISE_NATIVE_DEPLOYMENT_ROOT':str(bundle),'ENTERPRISE_NATIVE_ADMIN_ORIGIN':'https://native.example:4000','ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256':'a'*64,'ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD':'test-admin-trust','ENTERPRISE_NATIVE_ADMIN_MASTER_KEY':'sk-test-only','ENTERPRISE_NATIVE_INFERENCE_BASE_URL':'https://192.0.2.1:4000/v1','ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD':'test-control-key','ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD':'test-control-trust','ENTERPRISE_NATIVE_SERVICE_IDENTITIES':'worker:gateway:'+'b'*64,'ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256':'c'*64,'ENTERPRISE_NATIVE_FLEET_TRUST_SHA256':'c'*64,'ENTERPRISE_NATIVE_DIRECT_ROUTE_SHA256':'c'*64,'ENTERPRISE_NATIVE_WORKER_CHANNELS_SHA256':'c'*64}
base.write_text(''.join(k+'='+v+'\n' for k,v in base_values.items()));os.chmod(base,0o600)
def write_native(v):
 native.write_text(''.join(k+"='"+v+"'\n" for k,v in v.items()));os.chmod(native,0o600)
env={k:v for k,v in os.environ.items() if not k.startswith(('ENTERPRISE_','COMPOSE_'))};env['PATH']=env['PATH']+':/usr/local/bin';env.update(ENTERPRISE_ENV_FILE=str(base),ENTERPRISE_NATIVE_ENV_FILE=str(native))
command=['bash',str(root/'management/scripts/enterprise-native-compose.sh')]
checks=[]
def run(name,args=(),expected=0):
 p=subprocess.run([*command,*args],env=env,cwd=root,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 assert (p.returncode==0)==(expected==0),(name,p.returncode,p.stderr[:200])
 if not args:assert not p.stdout,(name,'Unexpected stdout')
 checks.append({'name':name,'exitCode':p.returncode,'passed':True})
 return p
try:
 write_native(values);p=run('resolved-overlay',('config','--format','json'));doc=json.loads(p.stdout);backend=doc['services']['backend'];e=backend['environment']
 assert set(doc['services'])=={'backend','frontend','postgres','redis','delivery-redis'}
 assert e['SPRING_PROFILES_ACTIVE']=='management,enterprise,enterprise-native'
 for k,v in values.items():
  if k!='ENTERPRISE_NATIVE_DEPLOYMENT_ROOT':assert str(e[k])==v,k
 for k in ['ENTERPRISE_DELIVERY_REDIS_PASSWORD','ENTERPRISE_DELIVERY_KEY']:assert e[k]==base_values[k]
 required=set(re.findall(r'\$\{([A-Z0-9_]+)\}',(root/'management/backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml').read_text()))
 assert required<=e.keys(),sorted(required-e.keys())
 assert str(e['ENTERPRISE_DESKTOP_SESSION_DURATION_SECONDS'])=='86400'
 assert {str(p['target']) for p in backend['ports']}=={'8080','9443'}
 control=next(p for p in backend['ports'] if str(p['target'])=='9443');assert control['host_ip']=='127.0.0.1' and str(control['published'])=='19443'
 mounts=[m for m in backend['volumes'] if m['target']=='/run/daswork-native'];assert len(mounts)==1 and mounts[0]['source']==str(bundle) and mounts[0]['read_only'] is True and mounts[0]['bind']['create_host_path'] is False
 assert not any('MOCK' in k or 'TEST' in k for k in e)
 run('default-quiet-config')
 for name in values:
  write_native({k:v for k,v in values.items() if k!=name});run('missing-'+name,expected=1)
 write_native(values);saved=env['ENTERPRISE_NATIVE_ENV_FILE'];env['ENTERPRISE_NATIVE_ENV_FILE']=str(work/'absent.env');run('missing-native-file',expected=1);env['ENTERPRISE_NATIVE_ENV_FILE']=saved
 payload=values|{'ENTERPRISE_NATIVE_ADMIN_MASTER_KEY':'sk-test-$(touch '+str(work/'must-not-exist')+')'};write_native(payload);p=run('dotenv-not-shell',('config','--format','json'));actual=json.loads(p.stdout)['services']['backend']['environment']['ENTERPRISE_NATIVE_ADMIN_MASTER_KEY']; (out/'compose-dollar-rendering.json').write_text(json.dumps({'literalFixture':payload['ENTERPRISE_NATIVE_ADMIN_MASTER_KEY'],'composeJsonRendering':actual},indent=2)+'\n'); assert actual.replace('$$','$')==payload['ENTERPRISE_NATIVE_ADMIN_MASTER_KEY'];assert not (work/'must-not-exist').exists()
 result={'state':'PASSED','checks':checks,'springPlaceholdersPresentInBackendEnvironment':sorted(required),'serviceNames':sorted(doc['services']),'noContainersStarted':True,'certificateOrManifestContentValidated':False,'nativeOrProviderCalls':0,'fixtureOnly':'test-only environment values, no operator environment file read','rawResolvedConfigPublished':False}
 (out/'compose-config-check.json').write_text(json.dumps(result,indent=2)+'\n');print(json.dumps({'state':'PASSED','checks':len(checks),'requiredSpringVariables':len(required),'containersStarted':0}))
finally:
 shutil.copy2(__file__,out/'runners'/Path(__file__).name)
 # Remove only this runner's temporary, test-only environment files.
 shutil.rmtree(work)
