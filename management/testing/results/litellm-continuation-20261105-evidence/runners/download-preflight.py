"""Read-only host HTTPS control for the two failed production download endpoints.

This is not a Docker builder probe. It changes no download source, proxy or CA.
No authorization headers or response bodies are collected.
"""
from pathlib import Path
from datetime import datetime, timezone
import json
import ssl
import time
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener, HTTPSHandler

out = Path(__file__).resolve().parent.parent / 'download-preflight.json'
assert not out.exists(), 'Preserve the previous observation'
checks = []
opener = build_opener(HTTPSHandler(context=ssl.create_default_context()))
for url in [
    'https://auth.docker.io/token?scope=repository%3Alibrary%2Fmaven%3Apull&service=registry.docker.io',
    'https://registry.npmjs.org/event-emitter/-/event-emitter-0.3.5.tgz',
]:
    row = {'url': url, 'method': 'HEAD', 'observedAt': datetime.now(timezone.utc).isoformat()}
    started = time.monotonic()
    try:
        with opener.open(Request(url, method='HEAD'), timeout=15) as response:
            row.update(status=response.status, tlsVerificationPassed=True)
    except HTTPError as error:
        row.update(status=error.code, tlsVerificationPassed=True)
        error.close()
    except (URLError, OSError, TimeoutError) as error:
        reason = getattr(error, 'reason', error)
        row.update(errorClass=type(error).__name__, reasonClass=type(reason).__name__,
                   certificateVerificationFailed=isinstance(reason, ssl.SSLCertVerificationError))
        if isinstance(reason, ssl.SSLCertVerificationError):
            row['verifyCode'] = reason.verify_code
            row['verifyMessage'] = reason.verify_message
    row['elapsedSeconds'] = round(time.monotonic() - started, 2)
    checks.append(row)
out.write_text(json.dumps({'scope': 'HOST_HTTPS_CONTROL_ONLY_NOT_DOCKER_BUILDER',
    'strictTls': True, 'authorizationHeadersSent': False, 'responseBodiesSaved': False,
    'downloadConfigurationChanged': False, 'checks': checks}, indent=2) + '\n')
print(json.dumps(checks))
