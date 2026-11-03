import subprocess,json,uuid,time
from pathlib import Path
out=Path('/Users/nallylin/Documents/code/dasCowork/management/testing/results/litellm-mig11-native-deployment-start-20261103-evidence');rows=[]
def d(*a):return subprocess.check_output(['docker',*a],stderr=subprocess.DEVNULL).decode()
for internal in [True,False]:
 token=uuid.uuid4().hex[:12];net=None;cid=None
 try:
  net=d('network','create',*(['--internal'] if internal else []),'--label','com.daswork.native-network-probe='+token,'daswork-native-port-'+token).strip()
  cid=d('run','-d','--network',net,'--label','com.daswork.native-network-probe='+token,'-p','127.0.0.1::6379','sha256:858f009f9709ce576febc734aa78b8f6d624b82571f9ddb6bda4377c833b3499','redis-server','--appendonly','no','--save','').strip()
  r=json.loads(d('inspect',cid))[0]
  rows.append({'internal':internal,'containerId':cid,'image':r['Image'],'running':r['State']['Running'],'configuredPorts':r['HostConfig']['PortBindings'],'actualPorts':r['NetworkSettings']['Ports']})
 finally:
  if cid:d('rm','-f',cid)
  if net:d('network','rm',net)
(out/'network-port-diagnostic.json').write_text(json.dumps(rows,indent=2)+'\n');print(json.dumps(rows))
