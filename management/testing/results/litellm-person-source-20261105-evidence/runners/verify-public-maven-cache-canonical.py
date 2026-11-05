"""Verify only the three failed public JARs, without reading Maven settings or credentials."""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
from pathlib import Path
import subprocess
import time

OUT = Path(__file__).resolve().parents[1]
REPORT = OUT / 'public-maven-cache-verification-canonical.json'
assert not REPORT.exists()
BASE = Path('/Users/nallylin/.m2/repository')
artifacts = [
    'org/springframework/boot/spring-boot-starter-aspectj/4.1.0/spring-boot-starter-aspectj-4.1.0.jar',
    'org/projectlombok/lombok/1.18.46/lombok-1.18.46.jar',
    'org/springframework/boot/spring-boot/4.1.0/spring-boot-4.1.0.jar',
]
started = time.monotonic()

def verify(relative):
    path = BASE / relative
    raw = path.read_bytes()
    result = {'relativePath': relative, 'bytes': len(raw), 'localSha256': hashlib.sha256(raw).hexdigest(),
              'localSha512': hashlib.sha512(raw).hexdigest(), 'accepted': False}
    url = 'https://repo1.maven.org/maven2/' + relative + '.sha512'
    response = subprocess.run(['curl', '--silent', '--show-error', '--fail', '--max-time', '20',
                               '--proto', '=https', url], capture_output=True, timeout=25)
    result['officialChecksumUrl'] = url
    result['curlExitCode'] = response.returncode
    if response.returncode == 0:
        value = response.stdout.decode().strip().split()[0].lower()
        if len(value) == 128 and all(c in '0123456789abcdef' for c in value):
            result['officialSha512'] = value
            result['accepted'] = value == result['localSha512']
    return result

with ThreadPoolExecutor(max_workers=3) as executor:
    results = list(executor.map(verify, artifacts))
report = {'scope': 'THREE_PUBLIC_JARS_CANONICAL_CENTRAL_ENDPOINT_ONLY', 'accepted': all(r['accepted'] for r in results), 'artifacts': results,
          'mavenSettingsOrCredentialsRead': False, 'tlsRelaxed': False, 'globalConfigurationChanged': False,
          'elapsedSeconds': round(time.monotonic() - started, 2)}
REPORT.write_text(json.dumps(report, indent=2) + '\n')
print(json.dumps(report), flush=True)
