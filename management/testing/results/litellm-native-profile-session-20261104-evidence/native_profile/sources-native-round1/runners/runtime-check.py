from pathlib import Path
import subprocess, json, hashlib, sys
root = Path(__file__).resolve().parents[5]
out = root/'management/testing/results/litellm-native-profile-session-20261104-evidence'/sys.argv[4].lower()
kind, number, label, scenario = sys.argv[1:]
def docker(*args): return subprocess.check_output(['/usr/local/bin/docker', *args], text=True)
lines = docker('ps','--filter',f'label=com.daswork.test-run={label}',
               '--format','{{.ID}} {{.Label "com.docker.compose.service"}}').splitlines()
containers = {line.split()[1]:line.split()[0] for line in lines}
seal = json.loads((out/f'seal-before-{kind}-round{number}.json').read_text())
jar = docker('exec',containers['backend'],'sha256sum','/app/app.jar').split()[0]
assert jar == seal['artifacts']['management/backend/ruoyi-admin/target/ruoyi-admin.jar']
prefix = 'management/frontend/dist/'
front = {n.removeprefix(prefix):h for n,h in seal['artifacts'].items() if n.startswith(prefix)}
raw = docker('exec',containers['frontend'],'sha256sum',*['/usr/share/nginx/html/'+name for name in front])
actual = {line.split()[1].removeprefix('/usr/share/nginx/html/'):line.split()[0] for line in raw.splitlines()}
assert actual == front
report = {'kind':kind,'round':int(number),'backendContainer':containers['backend'],
          'frontendContainer':containers['frontend'],'jarSha256':jar,'jarMatchesSeal':True,
          'frontendFiles':len(front),'frontendFilesMatchSeal':True,'frontendHashes':actual}
if kind == 'native':
    n = containers['native-management']
    names = ['proxy/management_endpoints/key_management_endpoints.py','proxy/management_endpoints/team_endpoints.py']
    code = "import pathlib,hashlib,json,importlib.util;from importlib.metadata import distribution;root=pathlib.Path(distribution('litellm').locate_file('litellm'));names="+repr(names)+";out={n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in names};policy=pathlib.Path(importlib.util.find_spec('daswork_native_policy').origin).parent;out['policy/key_permission.py']=hashlib.sha256((policy/'key_permission.py').read_bytes()).hexdigest();out['fixture/session-upstream.py']=hashlib.sha256(pathlib.Path('/tests/session-upstream.py').read_bytes()).hexdigest();out['fixture/session-server.py']=hashlib.sha256(pathlib.Path('/tests/session-server.py').read_bytes()).hexdigest();out['fixture/provider_recovery_faults.py']=hashlib.sha256(pathlib.Path('/tests/provider_recovery_faults.py').read_bytes()).hexdigest();print(json.dumps(out))"
    sources = json.loads(docker('exec',n,'python','-c',code))
    def sha(p): return hashlib.sha256(p.read_bytes()).hexdigest()
    expected = {name:sha(root/'reference-projects/litellm/litellm'/name) for name in names}
    expected['policy/key_permission.py'] = sha(root/'management/litellm-runtime/native-policy-v1/daswork_native_policy/key_permission.py')
    expected['fixture/session-server.py'] = sha(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-server.py')
    expected['fixture/session-upstream.py'] = sha(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py')
    expected['fixture/provider_recovery_faults.py'] = sha(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-provider-recovery-faults.py')
    assert sources == expected
    image = docker('inspect','--format','{{.Image}}',n).strip()
    assert image == 'sha256:8ee75635f962655bb0487b97627b9b33bf8f70750ed199c7ab02869c473c1a53'
    report.update(nativeContainer=n,nativeImageId=image,nativeInstalledSourcesAndMountedFixtureMatch=True,nativeSources=sources)
if scenario == 'MULTI_NATIVE':
    peer = containers['native-peer']
    peer_image = docker('inspect','--format','{{.Image}}',peer).strip()
    assert peer_image == report['nativeImageId']
    peer_sources = json.loads(docker('exec',peer,'python','-c',code))
    assert peer_sources == expected
    observer_source = root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-native-multi-observer.py'
    extra = {}
    for service in ['native-management','native-peer']:
        actual_observer = docker('exec',containers[service],'sha256sum','/tests/native_multi_observer.py').split()[0]
        assert actual_observer == sha(observer_source)
        proxy_sha = docker('exec',containers[service],'python','-c',"import pathlib,litellm,hashlib; print(hashlib.sha256((pathlib.Path(litellm.__file__).parent/'proxy/proxy_server.py').read_bytes()).hexdigest())").strip()
        assert proxy_sha == sha(root/'reference-projects/litellm/litellm/proxy/proxy_server.py')
        extra[service] = {'observerSha256':actual_observer,'proxySourceSha256':proxy_sha}
    gateway = docker('exec',containers['native-multi-gateway'],'sha256sum','/tests/gateway.py').split()[0]
    assert gateway == sha(root/'management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-native-multi-gateway.py')
    report.update(peerContainer=peer,peerImageId=peer_image,peerSourcesMatch=True,multiNodeSources=extra,gatewaySha256=gateway)
p = out/f'runtime-build-verification-{kind}-round{number}.json'
assert not p.exists()
p.write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps({k:v for k,v in report.items() if k not in ['frontendHashes','nativeSources']}))
