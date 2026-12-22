"""Drive the pinned Codex app-server over stdio. Secrets exist only in private pipes and disposable memory."""
import json
import os
import re
import select
import secrets
import subprocess
import tempfile
import time
from pathlib import Path

directory = Path(__file__).resolve().parent
binary = directory.parents[2] / 'desktop-app/node_modules/.bin/codex'
server = 'daswork_managed'


def certificates(folder):
    def run(*args):
        subprocess.run(['openssl', *args], cwd=folder, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    run('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Ephemeral MCP test CA',
        '-addext','basicConstraints=critical,CA:TRUE','-addext','keyUsage=critical,keyCertSign,cRLSign',
        '-keyout','ca.key','-out','ca.crt')
    for name, host, sans in [('native','litellm','DNS:litellm'),
                             ('inference','gateway.test','DNS:gateway.test,IP:127.0.0.1')]:
        run('req','-new','-newkey','rsa:2048','-nodes','-subj','/CN='+host,'-keyout',name+'.key','-out','req.csr')
        Path(folder,'ext').write_text('subjectAltName='+sans+'\nextendedKeyUsage=serverAuth\n')
        run('x509','-req','-in','req.csr','-days','1','-CA','ca.crt','-CAkey','ca.key','-CAcreateserial',
            '-extfile','ext','-out',name+'.crt')
    Path(folder,'ca.key').unlink()


def check_native(endpoint, ca, key, alias, name, account, model):
    with tempfile.TemporaryDirectory() as home:
        env = {'CODEX_HOME':home,'HOME':home,'PATH':os.environ['PATH'],'RUST_LOG':'error',
               'NO_PROXY':'127.0.0.1,localhost','CODEX_CA_CERTIFICATE':ca, 'SSL_CERT_FILE':ca}
        Path(home,'config.toml').write_text(f'''
model_provider = "daswork_enterprise"
model = "{model}"
cli_auth_credentials_store = "ephemeral"
forced_login_method = "api"
[model_providers.daswork_enterprise]
name = "DasWork Enterprise"
base_url = "https://{endpoint}/v1"
wire_api = "responses"
requires_openai_auth = true
supports_websockets = false
request_max_retries = 0
stream_max_retries = 0
''')
        with subprocess.Popen([binary,'app-server'],stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL,bufsize=0,env=env,cwd=home) as process:
            counter = 0

            def rpc(method, params):
                nonlocal counter
                counter += 1
                process.stdin.write((json.dumps(dict(id=counter,method=method,params=params))+'\n').encode())
                deadline = time.monotonic()+40
                while time.monotonic()<deadline:
                    if not select.select([process.stdout],[],[],max(0,deadline-time.monotonic()))[0]:
                        break
                    line=process.stdout.readline()
                    if not line:
                        raise AssertionError('app-server exited at '+method)
                    if key.encode() in line:
                        raise AssertionError('session key exposed by '+method)
                    message=json.loads(line)
                    if message.get('id')!=counter or 'method' in message:
                        continue
                    if 'error' in message:
                        raise AssertionError((method,message['error']['code']))
                    return message['result']
                raise AssertionError('app-server timeout at '+method)
            try:
                rpc('initialize',dict(clientInfo=dict(name='daswork_test',title='MCP',version='1.0.0'),
                    capabilities=dict(experimentalApi=True)))
                process.stdin.write(b'{"method":"initialized"}\n')
                assert rpc('account/login/start',dict(type='apiKey',apiKey=key))['type']=='apiKey'
                config=dict(features=dict(plugins=False),mcp_servers={server:dict(url='https://'+endpoint+'/mcp',enabled=True,required=False,
                    startup_timeout_sec=8,http_headers={'Authorization':'Bearer '+key,'x-mcp-servers':alias})})
                response=rpc('thread/start',dict(cwd=home,approvalPolicy='never',sandbox='read-only',config=config,
                                                   ephemeral=False,experimentalRawEvents=False))
                thread=response['thread']['id']
                def verify():
                    status=rpc('mcpServerStatus/list',dict(threadId=thread))
                    found=next((s for s in status['data'] if s['name']==server),None)
                    if found is None or name not in found['tools']:
                        raise AssertionError(('tools/list',None if not found else list(found['tools'])))
                    call=rpc('mcpServer/tool/call',dict(threadId=thread,server=server,tool=name,arguments={}))
                    assert call['content'][0]['text']==account
                verify()
                rpc('config/mcpServer/reload',{})
                verify()
                print('PASS native thread/start, discovery, call, reload, isolation',flush=True)
                rpc('turn/start',dict(threadId=thread,input=[dict(type='text',text='ping',text_elements=[])]))
                deadline=time.monotonic()+40
                pong=False
                while time.monotonic()<deadline:
                    if not select.select([process.stdout],[],[],max(0,deadline-time.monotonic()))[0]:
                        raise AssertionError('turn completion timeout')
                    raw=process.stdout.readline()
                    assert raw and key.encode() not in raw
                    event=json.loads(raw)
                    pong |= b'pong' in raw
                    if event.get('method')=='turn/completed':
                        turn=event['params']['turn']
                        if turn['status']!='completed' or not pong:
                            raise AssertionError(('turn',turn['status'],pong,(turn.get('error') or {}).get('codexErrorInfo')))
                        break
                else:
                    raise AssertionError('turn timeout')
                rpc('thread/unsubscribe',dict(threadId=thread))
                time.sleep(1)
                resumed=rpc('thread/resume',dict(threadId=thread,cwd=home,config=config,excludeTurns=True))
                assert resumed['thread']['id']==thread
                verify()
                rpc('thread/unsubscribe',dict(threadId=thread))
                time.sleep(1)
                without_gateway=dict(features=dict(plugins=False),mcp_servers={})
                rpc('thread/resume',dict(threadId=thread,cwd=home,config=without_gateway,excludeTurns=True))
                status=rpc('mcpServerStatus/list',dict(threadId=thread))
                assert not any(s['name']==server for s in status['data'])
                print('PASS same-key native streamed turn, resume with plugins off, disable and resume',flush=True)
            finally:
                process.terminate()
                try:
                    process.wait(timeout=10)
                except subprocess.TimeoutExpired:
                    process.kill()
        for path in Path(home).rglob('*'):
            if path.is_file() and not path.is_symlink() and key.encode() in path.read_bytes():
                raise AssertionError('key written to private runtime file '+path.name)


def test(compose, ca):
    endpoint = subprocess.check_output(compose + ['port','edge','443'],text=True).strip()
    assert endpoint.startswith('127.0.0.1:')
    ready = """from urllib.request import urlopen
from urllib.error import URLError
import ssl
try:
    urlopen("https://litellm:4000/health/liveliness", timeout=5)
except URLError as exc:
    if isinstance(exc.reason, ssl.SSLCertVerificationError):
        print(exc.reason)
        raise SystemExit(2)
    raise SystemExit(1)
"""
    for _ in range(45):
        probe = subprocess.run(compose + ['exec','-T','fixture','python','-c',ready],
                               stderr=subprocess.DEVNULL)
        if probe.returncode == 2:
            raise AssertionError('gateway certificate not trusted')
        if probe.returncode == 0:
            break
        time.sleep(2)
    else:
        raise AssertionError('local TLS gateway did not start')
    secrets_in_test = [b"test-fixture-secret", b"fixture-only-provider", b"/callback?code="]
    with subprocess.Popen(compose+['exec','-T','fixture','sh','-c','python /test/verify.py --native 3>&1 1>&2'],
                          stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True) as flow:
        try:
            for _ in range(2):
                line=flow.stdout.readline()
                if not line:
                    raise AssertionError('test authorization did not finish')
                payload=json.loads(line)
                secrets_in_test.append(payload[0].encode())
                check_native(endpoint,ca,*payload)
                flow.stdin.write('OK\n')
                flow.stdin.flush()
            assert flow.wait(timeout=60)==0
        finally:
            if flow.poll() is None:
                flow.stdin.close()
    logs = subprocess.check_output(compose+['logs','--no-color','gateway','edge','fixture'])
    if b'FIXTURE_WRONG_CREDENTIAL_DESTINATION' in logs:
        failures = set(re.findall(
            rb'FIXTURE_WRONG_CREDENTIAL_DESTINATION ((?:GET|POST) [a-z0-9./]+ [a-z-]+ (?:url|headers|body))', logs))
        raise AssertionError('test upstream received a credential for another destination: ' +
                             ', '.join(item.decode('ascii') for item in sorted(failures)))
    if any(secret in logs for secret in secrets_in_test):
        raise AssertionError('sensitive material in the test service logs')
    if b'FIXTURE_PROVIDER_MODEL_LIST_AUTHORIZED' in logs:
        print('PASS authenticated model discovery at the provider origin')
    print('PASS upstream credential isolation and redacted service logs')


if __name__ == '__main__':
    if not binary.is_file():
        raise SystemExit('Install the pinned desktop-app dependencies first')
    with tempfile.TemporaryDirectory(prefix='daswork-mcp-') as tls:
        certificates(tls)
        # The OpenAPI document is hosted on the isolated Compose network. Only allow the
        # synthetic service in this disposable copy, leaving production URL checks intact.
        config=(directory.parents[2]/'deployments/daswork/native.yaml').read_text()
        Path(tls,'fixture.yaml').write_text(config.replace('litellm_settings:\n',
            'litellm_settings:\n  user_url_allowed_hosts: [fixture]\n'))
        os.environ['MCP_TEST_TLS_DIR']=tls
        compose=['docker','compose','-p','dw-mcp-'+secrets.token_hex(5),
                 '-f',str(directory/'compose.yaml'),'-f',str(directory/'native.yaml')]
        try:
            subprocess.run(compose+['up','-d','--pull','never'],check=True)
            test(compose, str(Path(tls,'ca.crt')))
        finally:
            subprocess.run(compose+['down','--volumes','--timeout','5'],check=True)
