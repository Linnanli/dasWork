#!/usr/bin/env python3
"""Create private configuration for a new disposable menu-test project."""
import base64
import os
import pathlib
import secrets

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUTPUT = pathlib.Path('/private/tmp/dascowork-menu-test.env')
values = {}
for line in (ROOT / '.env.enterprise').read_text().splitlines():
    if line.strip() and not line.lstrip().startswith('#') and '=' in line:
        key, value = line.split('=', 1)
        values[key] = value
values.update({
    'ENTERPRISE_POSTGRES_DB': 'dascowork_menu_test',
    'ENTERPRISE_POSTGRES_USER': 'dascowork_menu_test',
    'ENTERPRISE_POSTGRES_PASSWORD': secrets.token_urlsafe(48),
    'ENTERPRISE_POSTGRES_PORT': '15434',
    'ENTERPRISE_REDIS_PASSWORD': secrets.token_urlsafe(48),
    'ENTERPRISE_REDIS_PORT': '16382',
    'ENTERPRISE_DELIVERY_REDIS_PASSWORD': secrets.token_urlsafe(48),
    'ENTERPRISE_DELIVERY_REDIS_PORT': '16383',
    'ENTERPRISE_DELIVERY_KEY': base64.b64encode(os.urandom(32)).decode(),
    'ENTERPRISE_JWT_SECRET': secrets.token_urlsafe(48),
    'ENTERPRISE_BACKEND_PORT': '18083',
    'ENTERPRISE_WEB_PORT': '8003',
})
try:
    fd = os.open(OUTPUT, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
except FileExistsError:
    raise SystemExit('Existing test configuration retained. Use it, or clean up the named test project first.')
with os.fdopen(fd, 'w') as stream:
    stream.write('\n'.join(key + '=' + value for key, value in values.items()) + '\n')
print('Private configuration created for dascowork-menu-test; no running instance was changed.')
