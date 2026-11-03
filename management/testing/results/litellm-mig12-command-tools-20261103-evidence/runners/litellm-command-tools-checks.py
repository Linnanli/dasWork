from pathlib import Path
import json,subprocess,sys,time,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig12-command-tools-20261103-evidence'
number,name=sys.argv[1:]
commands={'test-typecheck':['./node_modules/.bin/tsc','-p','tests/tsconfig.json'],
 'test-lint':['./node_modules/.bin/oxlint','tests/e2e/desktop-native-session.spec.ts','tests/fixtures/native-command-tools.ts','tests/fixtures/native-session.ts'],
 'python-syntax':['python3','-c',"import ast,pathlib;ast.parse(pathlib.Path('management/backend/ruoyi-admin/src/test/resources/enterprise/litellm-session-chain-upstream.py').read_text());print('Python AST syntax OK')"]}
command=commands[name];meta=out/f'{name}-round{number}-meta.json';assert not meta.exists();t=time.monotonic()
with (out/f'{name}-round{number}.log').open('wb') as log:
 r=subprocess.run(command,cwd=root if name=='python-syntax' else root/'management/frontend',stdout=log,stderr=subprocess.STDOUT)
meta.write_text(json.dumps({'command':command,'exitCode':r.returncode,'elapsedSeconds':round(time.monotonic()-t,2)},indent=2)+'\n')
shutil.copy2(__file__,out/'runners'/Path(__file__).name)
print(meta.read_text());sys.exit(r.returncode)
