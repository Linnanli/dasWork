"""Run in the fixture container. Exercise the fixed LiteLLM HTTP API, never a production gateway."""
import base64
import hashlib
import http.cookiejar
import json
import os
import secrets
import sys
import time
import uuid
from datetime import datetime
from urllib import request, error, parse

from importlib.metadata import version

assert version('litellm') == '1.114.2'
tls = bool(os.getenv('MCP_TEST_INGRESS'))
origin = 'https://litellm:4000' if tls else 'http://gateway:4000'
edge = 'https://gateway.test' if tls else origin
callback = 'https://work.test/api/desktop/ai/mcp/callback' if tls else 'http://localhost:33418/callback'
admin = 'sk-isolated-mcp-integration-only'
suffix = secrets.token_hex(5)
alias = 'who' + suffix
headers = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream'}


def api(path, body=None, key=admin, method=None, form=False, denied=False, extra=None):
    data = None if body is None else (parse.urlencode(body) if form else json.dumps(body)).encode()
    head = {**headers, 'Authorization': 'Bearer '+key, **(extra or {})}
    if form:
        head['Content-Type'] = 'application/x-www-form-urlencoded'
    base = edge if path in ('/mcp','/v1/responses') else origin
    req = request.Request(base+path, data, head, method=method)
    try:
        with request.urlopen(req, timeout=25) as resp:
            raw = resp.read().decode()
            if denied:
                raise AssertionError('unexpected access '+path)
            if not raw:
                return {}
            if resp.headers.get_content_type() == 'text/event-stream':
                raw = next(line[5:] for line in raw.splitlines() if line.startswith('data:'))
            return json.loads(raw)
    except error.HTTPError as exc:
        if denied and exc.code in (401,403):
            return
        raise AssertionError((path.split('?')[0],exc.code)) from None


class Browser(request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, hdrs, newurl):
        if newurl.startswith(callback+'?'):
            self.result = dict(parse.parse_qsl(parse.urlsplit(newurl).query))
            return None
        return super().redirect_request(req,fp,code,msg,hdrs,newurl)


def connect(key):
    browser = Browser()
    agent = request.build_opener(browser,request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    verifier = secrets.token_urlsafe(48)
    state = secrets.token_urlsafe(32)
    challenge = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip('=')
    query = parse.urlencode(dict(redirect_uri=callback, state=state, code_challenge=challenge,
                                 code_challenge_method='S256', response_type='code'))
    try:
        agent.open(edge+'/'+alias+'/authorize?'+query, timeout=20)
    except error.HTTPError as exc:
        if not hasattr(browser, 'result'):
            raise AssertionError(('authorize',exc.code,parse.urlsplit(exc.url).path)) from None
    assert browser.result['state'] == state and 'code' in browser.result, list(browser.result)
    api('/v1/mcp/server/oauth/'+sid+'/token',dict(grant_type='authorization_code',code=browser.result['code'],
        code_verifier=verifier,redirect_uri=callback),key,form=True)
    entries=api('/v1/mcp/user-credentials',key=key)
    return next((c['connected_at'],c['expires_at']) for c in entries if c['server_id']==sid and c['has_credential'])


def mcp(key, method, params):
    result = api('/mcp',dict(jsonrpc='2.0',id=1,method=method,params=params),key,extra={'x-mcp-servers':alias})
    assert 'result' in result and not result['result'].get('isError'), (method, list(result))
    return result['result']


def permissions(enabled):
    routes = ['/responses','/v1/responses']
    if enabled:
        routes += ['/mcp','/v1/mcp/user-credentials','/v1/mcp/server/oauth/'+sid+'/token',
                   '/v1/mcp/server/'+sid+'/oauth-user-credential']
    return dict(allowed_routes=routes,object_permission=dict(mcp_servers=[sid] if enabled else ['no-mcp-servers']))


if tls:
    for path in ('/key/list','/v1/mcp/user-credentials','/v1/mcp/server','/mcp?servers=all',
                 '/ui/skills/','/skill-hub/skills','/claude-code/marketplace.json'):
        try:
            request.urlopen(edge+path, timeout=10)
            raise AssertionError('unexpected public route')
        except error.HTTPError as exc:
            assert exc.code == 404, exc.code
    print('PASS TLS ingress denies management and personal endpoints',flush=True)

server = api('/v1/mcp/server',dict(server_name=alias,alias=alias,url='http://fixture:8100/mcp',
    transport='http',auth_type='oauth2',oauth2_flow='authorization_code',allow_all_keys=False,
    credentials=dict(client_id='test-client',client_secret='test-fixture-secret',scopes=['read']),
    allowed_tools=['whoami'],authorization_url='http://fixture:8100/authorize', token_url='http://fixture:8100/token'))
sid=server['server_id']
model='model-'+suffix
api('/model/new',dict(model_name=model,litellm_params=dict(model='openai/gpt-4o',
    api_key='fixture-only-provider',api_base='http://model-provider:8100/v1')))
team=api('/team/new',dict(team_alias=alias,models=[model]))['team_id']
api('/team/update',dict(team_id=team,object_permission=dict(mcp_servers=[sid])))
info=api('/team/info?team_id='+team)['team_info']
assert info['object_permission']['mcp_servers']==[sid]
assert any(s['server_id']==sid for s in api('/v1/mcp/server'))
draft=dict(transport='http',url='http://fixture:8100/mcp',auth_type='none',server_name='test'+suffix,alias='test'+suffix)
assert api('/mcp-rest/test/connection',draft)['status']=='ok'
assert api('/mcp-rest/test/tools/list',draft)['tools'][0]['name']=='whoami'
other_id=str(uuid.uuid4())
draft.update(server_id=other_id,allow_all_keys=False,mcp_info=dict(daswork_display_name='知识库',daswork_icon='https://example.org/icon.svg'))
other=api('/v1/mcp/server',draft)
assert other['server_id']==other_id
def check_metadata():
    info=next(s for s in api('/v1/mcp/server') if s['server_id']==other_id)['mcp_info']
    assert all(info.get(k)==v for k,v in draft['mcp_info'].items())
check_metadata()
draft['mcp_info'].update(daswork_display_name='资料库',daswork_icon='https://example.org/new.svg')
updated=api('/v1/mcp/server',dict(draft,description='updated'),method='PUT')
assert updated['server_id']==other['server_id'] and updated['description']=='updated'
check_metadata()
if tls:
    spec='http://fixture:8100/openapi.json'
    for url,spec_path in [(None,spec),(draft['url'],None)]:
        api('/v1/mcp/server',dict(draft,url=url,spec_path=spec_path),method='PUT')
        saved=next(s for s in api('/v1/mcp/server') if s['server_id']==other_id)
        assert saved.get('url')==url and saved.get('spec_path')==spec_path, (saved.get('url'),saved.get('spec_path'))
    print('PASS display metadata and HTTP / OpenAPI endpoint switches',flush=True)
api('/v1/mcp/server/'+other['server_id'],method='DELETE')
assert not any(s['server_id']==other['server_id'] for s in api('/v1/mcp/server'))
print('PASS management CRUD, tools preview and connection test',flush=True)
seen=set()
sessions=[]
for user in ('alice','bob'):
    uid=user+suffix
    api('/user/new',dict(user_id=uid,user_role='internal_user',auto_create_key=False))
    api('/team/member_add',dict(team_id=team,member=dict(user_id=uid,role='user')))
    created=api('/key/generate',dict(user_id=uid,team_id=team,duration='1h',models=['all-team-models'],
                                     allowed_routes=['/responses','/v1/responses'],key_alias=uid))
    key=created['key']
    fingerprint=hashlib.sha256(key.encode()).hexdigest()
    api('/mcp',{},key,denied=True)
    api('/key/update',dict(key=fingerprint,**permissions(True)))
    row=api('/key/list?key_alias='+uid+'&return_full_object=true')['keys'][0]
    assert abs((datetime.fromisoformat(row['expires']) - datetime.fromisoformat(created['expires'])).total_seconds())<0.001, (row['expires'],created['expires'])
    assert row['object_permission']['mcp_servers']==[sid], (sid,row['object_permission'].get('mcp_servers'))
    print('PASS in-place grant',user,flush=True)
    api('/key/list',key=key,denied=True)
    inference=api('/v1/responses',dict(model=model,input='ping'),key)
    assert inference['output'][0]['content'][0]['text']=='pong'
    print('PASS Responses with same Key',user,flush=True)
    stored=connect(key)
    print('PASS authorization + stored credential',user,flush=True)
    time.sleep(1.5)
    tools=mcp(key,'tools/list',{})['tools']
    name=next(t['name'] for t in tools if t['name'].endswith('whoami'))
    account=mcp(key,'tools/call',dict(name=name,arguments={}))['content'][0]['text']
    assert account.startswith('account-') and account not in seen
    seen.add(account)
    print('PASS expired access token refreshed by LiteLLM',user,flush=True)
    if '--native' in sys.argv:
        # Consumed on a private pipe by native_test.py. Never print the secret to a console.
        with os.fdopen(3,'w',closefd=False) as pipe:
            pipe.write(json.dumps([key,alias,name,account,model])+'\n')
        if input()!='OK':
            raise AssertionError('native MCP test failed')
    api('/key/update',dict(key=fingerprint,blocked=True))
    api('/mcp',{},key,denied=True)
    api('/v1/responses',dict(model=model,input='ping'),key,denied=True)
    api('/key/update',dict(key=fingerprint,blocked=False))
    assert mcp(key,'tools/call',dict(name=name,arguments={}))['content'][0]['text']==account
    sessions.append((user,key,fingerprint,name,account,stored))

for user,key,fingerprint,name,account,stored in sessions:
    # Both grants exist at once. Revoking Alice must not affect Bob.
    assert mcp(key,'tools/call',dict(name=name,arguments={}))['content'][0]['text']==account
    assert connect(key)!=stored, 'reconnect did not change saved credential metadata'
    entries=api('/v1/mcp/user-credentials',key=key)
    assert len([r for r in entries if r['server_id']==sid and r['has_credential']])==1
    renewed=mcp(key,'tools/call',dict(name=name,arguments={}))['content'][0]['text']
    assert renewed.startswith('account-') and renewed not in seen
    seen.add(renewed)
    print('PASS reconnect replaces single account',user,flush=True)
    api('/v1/mcp/server/'+sid+'/oauth-user-credential',key=key,method='DELETE')
    assert not api('/v1/mcp/user-credentials',key=key)
    api('/key/update',dict(key=fingerprint,**permissions(False)))
    api('/mcp',{},key,denied=True)
    assert api('/v1/responses',dict(model=model,input='ping'),key)['status']=='completed'
    api('/key/delete',dict(keys=[fingerprint]))
    print('PASS tools, block, restore, disconnect, revoke',user,flush=True)
print('PASS employee isolation')
