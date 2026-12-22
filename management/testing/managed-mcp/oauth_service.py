"""Isolated OAuth authorization-code/PKCE issuer and Streamable HTTP MCP resource."""
import base64
import hashlib
import json
import os
import re
import secrets
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, unquote_to_bytes, urlencode, urlsplit

codes = {}
tokens = {}
refreshes = {}
accounts = 0
issued = set()
issuer = 'http://fixture:8100'
provider_host = 'model-provider:8100'
provider_auth = 'Bearer fixture-only-provider'
provider_routes = {('GET', '/v1/models'), ('POST', '/v1/responses')}
gateway = 'https://gateway.test' if os.getenv('MCP_TEST_INGRESS') else 'http://gateway:4000'


class Service(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def check_destination(self, raw=b''):
        # Only the gateway receives virtual keys. Check all headers, not just Authorization.
        parts = {'url': unquote_to_bytes(self.path), 'headers': self.headers.as_bytes(), 'body': raw}
        wrong = set()
        host = self.headers.get('Host')
        route = (self.command, self.path)
        provider_call = host == provider_host and route in provider_routes
        tokens_to_check = issued.copy() if host == provider_host or route in provider_routes else ()
        token_call = host == urlsplit(issuer).netloc and route == ('POST', '/token')
        for location, data in parts.items():
            if re.search(rb'(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{16,}', data):
                wrong.add(('virtual-key', location))
            if any(value in data for value in tokens_to_check):
                wrong.add(('oauth-token', location))
            if b'fixture-only-provider' in data and not (
                provider_call and location == 'headers' and self.headers.get('Authorization') == provider_auth
                and data.count(b'fixture-only-provider') == 1
            ):
                wrong.add(('provider', location))
            if not token_call and b'test-fixture-secret' in data:
                wrong.add(('oauth-client', location))
        if wrong:
            # A gateway can swallow failed discovery requests. Fail the test via a safe marker too.
            path = urlsplit(self.path).path
            if path.startswith('/.well-known/'):
                path = 'discovery'
            elif path not in ('/authorize', '/token', '/revoke', '/register', '/mcp', '/openapi.json', '/ping',
                              '/v1/responses', '/v1/models', '/v1/chat/completions', '/v1/embeddings', '/v1', '/'):
                path = 'other'
            for kind, location in sorted(wrong):
                print('FIXTURE_WRONG_CREDENTIAL_DESTINATION', self.command, path, kind, location, flush=True)
            self.reply({}, 403)
            return False
        if route in provider_routes and (not provider_call or self.headers.get('Authorization') != provider_auth):
            self.reply({}, 401)
            return False
        return True

    def reply(self, data, status=200):
        raw = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if not self.check_destination():
            return
        if self.path == '/v1/models':
            print('FIXTURE_PROVIDER_MODEL_LIST_AUTHORIZED', flush=True)
            return self.reply(dict(object='list', data=[dict(id='gpt-4o', object='model', owned_by='fixture')]))
        path = urlsplit(self.path)
        if path.path == '/openapi.json':
            return self.reply(dict(openapi='3.0.0',info=dict(title='Fixture',version='1'),
                servers=[dict(url=issuer)],paths={'/ping':{'get':dict(operationId='ping',
                    responses={'200':dict(description='ok')})}}))
        if path.path == '/ping':
            return self.reply({'answer':'pong'})
        if path.path.startswith('/.well-known/'):
            return self.reply(dict(issuer=issuer, resource=issuer+'/mcp', authorization_servers=[issuer],
                                   authorization_endpoint=issuer+'/authorize', token_endpoint=issuer+'/token',
                                   code_challenge_methods_supported=['S256'], response_types_supported=['code']))
        if path.path != '/authorize':
            return self.reply({}, 405)
        q = dict(parse_qsl(path.query))
        if (q.get('client_id') != 'test-client' or q.get('redirect_uri') != gateway+'/callback'
                or q.get('code_challenge_method') != 'S256' or not q.get('code_challenge')):
            return self.reply({}, 400)
        code = secrets.token_urlsafe(30)
        issued.add(code.encode())
        codes[code] = q['code_challenge'], q['redirect_uri']
        self.send_response(302)
        self.send_header('Location', q['redirect_uri']+'?'+urlencode(dict(code=code, state=q['state'])))
        self.end_headers()

    def do_POST(self):
        raw = self.rfile.read(int(self.headers['Content-Length']))
        if not self.check_destination(raw):
            return
        if self.path == '/v1/responses':
            result=dict(id='resp_fixture', object='response', created_at=1730000000,
                status='completed', model='gpt-4o', output=[dict(id='msg_fixture',type='message',
                    role='assistant',status='completed',content=[dict(type='output_text',text='pong',annotations=[])])],
                usage=dict(input_tokens=1, output_tokens=1,total_tokens=2))
            if not json.loads(raw).get('stream'):
                return self.reply(result)
            self.send_response(200)
            self.send_header('Content-Type', 'text/event-stream')
            self.end_headers()
            item=result['output'][0]
            def event(kind, **attrs):
                data=json.dumps(dict(type='response.'+kind,**attrs))
                self.wfile.write(('event: response.'+kind+'\ndata: '+data+'\n\n').encode())
            event('created',response={**result,'output':[],'status':'in_progress'})
            event('output_item.added',output_index=0,item={**item,'content':[],'status':'in_progress'})
            event('output_text.delta',item_id=item['id'],output_index=0,content_index=0,delta='pong')
            event('output_item.done',output_index=0,item=item)
            event('completed',response=result)
            return
        if self.path == '/token':
            global accounts
            q = dict(parse_qsl(raw.decode()))
            if q.get('grant_type') == 'refresh_token':
                account = refreshes.pop(q.get('refresh_token'),None)
                if account is None:
                    return self.reply(dict(error='invalid_grant'),400)
                secret = secrets.token_urlsafe(32)
                issued.add(secret.encode())
                tokens[secret] = account
                return self.reply(dict(access_token=secret, token_type='Bearer', expires_in=3600))
            challenge = base64.urlsafe_b64encode(hashlib.sha256(q['code_verifier'].encode()).digest()).decode().rstrip('=')
            if codes.pop(q.get('code'), None) != (challenge, q.get('redirect_uri')):
                return self.reply(dict(error='invalid_grant'), 400)
            secret = secrets.token_urlsafe(32)
            # The short-lived initial token is intentionally unusable after its one-second window.
            accounts += 1
            refresh = secrets.token_urlsafe(32)
            issued.update((secret.encode(), refresh.encode()))
            refreshes[refresh] = 'account-'+str(accounts)
            return self.reply(dict(access_token=secret,refresh_token=refresh,token_type='Bearer',expires_in=1))
        if self.path != '/mcp':
            return self.reply({}, 404)
        req = json.loads(raw)
        method = req.get('method')
        if method.startswith('notifications/'):
            return self.reply({}, 202)
        if method == 'initialize':
            result = dict(protocolVersion=req['params']['protocolVersion'], capabilities=dict(tools={}),
                          serverInfo=dict(name='test', version='1'))
        elif method == 'tools/list':
            result = dict(tools=[dict(name='whoami', description='Current account',
                                      inputSchema=dict(type='object', properties={}))])
        elif method == 'tools/call':
            account = tokens.get(self.headers.get('Authorization','').removeprefix('Bearer '))
            if not account or req['params']['name'] != 'whoami':
                return self.reply({}, 401)
            result = dict(content=[dict(type='text', text=account)])
        else:
            result = {}
        self.reply(dict(jsonrpc='2.0', id=req['id'], result=result))


ThreadingHTTPServer(('0.0.0.0', 8100), Service).serve_forever()
