from pathlib import Path
import json,hashlib,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-execution-key-write-retirement-20261103-evidence'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
def sha(data):return hashlib.sha256(data).hexdigest()
result={}
for roundname in ['backend-round1','backend-round2']:
 seal=json.loads((out/(roundname+'-source-seal.json')).read_text());saved=0
 for name,h in seal.items():
  if h is None:assert not (root/name).exists();continue
  data=(root/name).read_bytes()
  if sha(data)!=h:
   assert roundname=='backend-round1',name;s=data.decode()
   if name.endswith('/src/main/java/org/dromara/web/enterprise/execution/DesktopCredentialController.java'):
    a,b=m.span(s,'writeClaim');s=s[:a]+s[b:];s=s.replace('    /** Shared original diagnostic-delivery formatter; retired task POSTs never call it. */\n','').replace('import java.io.IOException;\n','').replace('import java.io.OutputStream;\n','').replace('import org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter;\n','')
   elif name.endswith('/DesktopCredentialResponseTest.java') or name.endswith('/HistoricalDesktopReplacementKeyControllerFixture.java'):s=s.replace('DesktopCredentialController.writeClaim','HistoricalDesktopCredentialControllerFixture.writeClaim')
   else:raise AssertionError(name)
   data=s.encode();assert sha(data)==h,name
  dest=out/'sources'/('failed-'+roundname)/name;assert not dest.exists();dest.parent.mkdir(parents=True,exist_ok=True);dest.write_bytes(data);saved+=1
 result[roundname]={'savedExistingSources':saved,'deletedEntries':sum(h is None for h in seal.values()),'allHashesMatchOriginalRoundSeal':True}
p=out/'source-and-jar-proof-backend-round2.json';assert not p.exists();shutil.copy2(out/'source-and-jar-proof.json',p)
(out/'failed-round-source-snapshots.json').write_text(json.dumps(result,indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps(result))
