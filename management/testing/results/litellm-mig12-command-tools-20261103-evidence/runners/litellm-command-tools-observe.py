from pathlib import Path
import json,subprocess,sys,re,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig12-command-tools-20261103-evidence'
number,label=sys.argv[1:]
ids=subprocess.check_output(['/usr/local/bin/docker','ps','-q','--filter','label=com.daswork.test-run='+label,'--filter','label=com.docker.compose.service=native-management'],text=True).split()
if len(ids)!=1:print(json.dumps({'liveNativeContainers':len(ids),'observation':'NO_LIVE_TARGET'}));sys.exit(0)
raw=subprocess.check_output(['/usr/local/bin/docker','logs',ids[0]],text=True,stderr=subprocess.STDOUT)
keys={'id','mode','phase','toolName','toolResultCount','markerPresent','cwdMatches'}
values=[]
for match in re.finditer(r'DASWORK_SESSION_NATIVE_COMMAND_TOOL (\{[^\n]*\})',raw):
 row=json.loads(match.group(1));values.append({k:v for k,v in row.items() if k in keys})
p=out/f'native-round{number}-tool-observations.json';assert not p.exists();p.write_text(json.dumps(values,indent=2)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(json.dumps({'liveNativeContainers':1,'observations':values}))
