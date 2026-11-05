from pathlib import Path
import subprocess,os,tempfile,json,re,shutil
root=Path(__file__).resolve().parents[5];out=root/'management/testing/results/litellm-native-profile-wiring-20261104-evidence'
work=Path(tempfile.mkdtemp(prefix='native-profile-wiring-config-'));base=work/'base.env';native=work/'native.env';bundle=work/'deployment files';bundle.mkdir()
values={'ENTERPRISE_AI_SETTLEMENT_CURRENCY':'CNY','ENTERPRISE_AI_ALLOWED_PROVIDER_HOSTS':'api.provider.example','ENTERPRISE_NATIVE_DEPLOYMENT_ROOT':str(bundle),'ENTERPRISE_NATIVE_ADMIN_ORIGIN':'https://native.example:4000','ENTERPRISE_NATIVE_ADMIN_CERTIFICATE_SHA256':'a'*64,'ENTERPRISE_NATIVE_ADMIN_TRUST_STORE_PASSWORD':'test-admin-trust','ENTERPRISE_NATIVE_ADMIN_MASTER_KEY':'sk-test-only','ENTERPRISE_NATIVE_INFERENCE_BASE_URL':'https://192.0.2.1:4000/v1','ENTERPRISE_NATIVE_CONTROL_KEY_STORE_PASSWORD':'test-control-key','ENTERPRISE_NATIVE_CONTROL_TRUST_STORE_PASSWORD':'test-control-trust','ENTERPRISE_NATIVE_SERVICE_IDENTITIES':'first:other-gateway:'+'d'*64+',worker:gateway:'+'b'*64,'ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID':'worker','ENTERPRISE_NATIVE_FLEET_MANIFEST_SHA256':'c'*64,'ENTERPRISE_NATIVE_FLEET_TRUST_SHA256':'c'*64,'ENTERPRISE_NATIVE_DIRECT_ROUTE_SHA256':'c'*64,'ENTERPRISE_NATIVE_WORKER_CHANNELS_SHA256':'c'*64}
base.write_text('ENTERPRISE_POSTGRES_PASSWORD=test-only\nENTERPRISE_REDIS_PASSWORD=test-only\nENTERPRISE_DELIVERY_REDIS_PASSWORD=test-only\nENTERPRISE_DELIVERY_KEY=dGVzdC1vbmx5\nENTERPRISE_JWT_SECRET=test-only\n');base.chmod(0o600)
env={k:v for k,v in os.environ.items() if not k.startswith(('ENTERPRISE_','COMPOSE_'))};env['PATH']=env.get('PATH','')+':/usr/local/bin';env.update(ENTERPRISE_ENV_FILE=str(base),ENTERPRISE_NATIVE_ENV_FILE=str(native))
checks=[]
def run(name,settings,args=(),ok=True):
 native.write_text(''.join(k+"='"+v+"'\n" for k,v in settings.items()));native.chmod(0o600)
 result=subprocess.run(['bash',str(root/'management/scripts/enterprise-native-compose.sh'),*args],env=env,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
 assert (result.returncode==0)==ok,(name,result.returncode)
 if not ok:assert 'ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID' in result.stderr
 if not args:assert not result.stdout
 checks.append({'name':name,'exitCode':result.returncode,'passed':True});return result
try:
 result=run('explicit-non-first-selection-wired',values,('config','--format','json'))
 e=json.loads(result.stdout)['services']['backend']['environment']
 assert e['ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID']=='worker'
 assert e['ENTERPRISE_NATIVE_SERVICE_IDENTITIES'].startswith('first:')
 required=set(re.findall(r'\$\{([A-Z0-9_]+)\}',(root/'management/backend/ruoyi-admin/src/main/resources/application-enterprise-native.yml').read_text()))
 assert required<=e.keys(),sorted(required-e.keys())
 assert 'ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID' in required
 run('quiet-config',values)
 run('missing-selection-rejected', {k:v for k,v in values.items() if k!='ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID'},ok=False)
 run('empty-selection-rejected',values|{'ENTERPRISE_NATIVE_GATEWAY_SERVICE_ID':''},ok=False)
 (out/'compose-check.json').write_text(json.dumps({'state':'PASSED','checks':checks,'requiredProfileVariablesWired':sorted(required),'containersStarted':0,'paidCalls':0,'rawResolvedConfigPublished':False},indent=2)+'\n');print('compose checks passed:',len(checks))
finally:shutil.rmtree(work)
