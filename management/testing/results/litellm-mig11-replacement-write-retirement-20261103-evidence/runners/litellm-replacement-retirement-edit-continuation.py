from pathlib import Path
import re,shutil,importlib.util
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-replacement-write-retirement-20261103-evidence';main=root/'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise';test=root/'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'
spec=importlib.util.spec_from_file_location('methods','/tmp/litellm-task-retirement-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
renames={'DesktopCredentialReplacementService':'HistoricalDesktopCredentialReplacementServiceFixture','DesktopReplacementKeyService':'HistoricalDesktopReplacementKeyServiceFixture','NativeCredentialReplacementIntentService':'HistoricalNativeCredentialReplacementIntentFixture','DesktopCredentialReplacementController':'HistoricalDesktopCredentialReplacementControllerFixture','DesktopReplacementKeyController':'HistoricalDesktopReplacementKeyControllerFixture'}
p=main/'gateway/GatewayServiceConfiguration.java';s=p.read_text();a,b=m.span(s,'nativeCredentialReplacementIntents');s=s[:a]+s[b:];p.write_text(s)
(main/'gateway/NativeCredentialReplacementIntentService.java').unlink()
for filename in ['NativeTurnActivationIT.java','NativeDiagnosticWorkbenchEmployee.java']:
 p=test/'gateway'/filename;s=p.read_text()
 for before,after in renames.items():s=re.sub(r'\b'+before+r'\b',after,s)
 p.write_text(s)
p=test/'gateway/NativeRequestFixtureIsolationTest.java';s=p.read_text();anchor='    }\n    @TestComponent';assert anchor in s
extra=''
for owner in ['DesktopCredentialReplacementController','DesktopReplacementKeyController']:extra+='        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.'+renames[owner]+'.class).isEmpty());\n'
s=s.replace(anchor,extra+anchor,1);anchor='org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class})';assert anchor in s;s=s.replace(anchor,'org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class,'+','.join('org.dromara.web.enterprise.execution.'+renames[n]+'.class' for n in ['DesktopCredentialReplacementController','DesktopReplacementKeyController'])+'})',1);p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);shutil.copy2('/tmp/litellm-task-retirement-methods.py',out/'runners/method-helper.py');print('Retired replacement writers; preserved original reads and added explicit historical fixtures')
