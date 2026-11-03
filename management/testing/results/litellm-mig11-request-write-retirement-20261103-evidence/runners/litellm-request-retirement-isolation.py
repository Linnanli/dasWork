from pathlib import Path
import json,hashlib,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');out=root/'management/testing/results/litellm-mig11-request-write-retirement-20261103-evidence';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/gateway/'
assert all(json.loads((out/f'backend-round{i}-meta.json').read_text())['state']=='FINISHED' for i in [1,2,3])
for name in ['final-closure-verification.json','source-build-seal.json','source-and-jar-proof.json','increment-code-and-docs.patch']:
 p=out/name;q=out/('before-fixture-isolation-'+name);assert not q.exists();shutil.copy2(p,q)
for name in ['HistoricalGatewayRequestRegistrationControllerFixture','HistoricalDesktopRequestRegistrationControllerFixture']:
 p=root/test/(name+'.java');s=p.read_text();assert '@org.springframework.boot.test.context.TestComponent' not in s;s=s.replace('@SaIgnore @RestController','@org.springframework.boot.test.context.TestComponent\n@SaIgnore @RestController');p.write_text(s)
p=root/test/'NativeRequestFixtureIsolationTest.java';assert not p.exists()
p.write_text('''package org.dromara.web.enterprise.gateway;

import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.context.TypeExcludeFilter;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.context.TestComponent;
import org.springframework.context.ApplicationContext;
import org.springframework.context.annotation.ComponentScan;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.FilterType;
import static org.junit.jupiter.api.Assertions.assertTrue;

/** Actual Boot test scanning must not discover the historical endpoints, even when gateway conditions match. */
@Tag("unit")
@SpringBootTest(classes=NativeRequestFixtureIsolationTest.Scan.class,webEnvironment=SpringBootTest.WebEnvironment.NONE,
    properties={"enterprise.enabled=true","enterprise.ai.gateway.enabled=true"})
class NativeRequestFixtureIsolationTest {
    @Autowired ApplicationContext application;
    @Test void historicalHttpFixturesAreExcludedFromDefaultBootTestScanning(){
        assertTrue(application.getBeansOfType(HistoricalGatewayRequestRegistrationControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(HistoricalDesktopRequestRegistrationControllerFixture.class).isEmpty());
    }
    @TestComponent
    @Configuration(proxyBeanMethods=false)
    @ComponentScan(basePackageClasses=HistoricalGatewayRequestRegistrationControllerFixture.class,useDefaultFilters=false,
        includeFilters=@ComponentScan.Filter(type=FilterType.ASSIGNABLE_TYPE,classes={HistoricalGatewayRequestRegistrationControllerFixture.class,HistoricalDesktopRequestRegistrationControllerFixture.class}),
        excludeFilters=@ComponentScan.Filter(type=FilterType.CUSTOM,classes=TypeExcludeFilter.class))
    static class Scan { }
}
''')
frozen=json.loads((out/'source-at-backend-round3.json').read_text());paths=list(frozen)+[str(p.relative_to(root))];updated={n:hashlib.sha256((root/n).read_bytes()).hexdigest() for n in paths};changed=[n for n in paths if n not in frozen or frozen[n]!=updated[n]]
java=[n for n in changed if n.endswith('.java')];assert len(java)==3 and not any('/src/main/' in n for n in java)
(out/'source-at-backend-round4.json').write_text(json.dumps(updated,indent=2)+'\n')
for n in java:
 dest=out/'backend-round4-sources'/n;dest.parent.mkdir(parents=True,exist_ok=True);shutil.copy2(root/n,dest)
(out/'round4-scope.json').write_text(json.dumps({'reason':'Final review found historical HTTP fixtures were ordinary scanned Controllers on the test classpath. Mark test components, verify actual Boot exclusion and explicit historical HTTP import.','productionCodeChanged':False,'existingAssertionsChanged':False,'changedJavaPaths':java,'selectedCases':['NativeRequestFixtureIsolationTest','NativeTurnActivationIT#businessRegistrationHttpFinalAdmissionAndOriginalRecoveryUseOnlyV2WireSemantics'],'inferenceCalls':0},indent=2)+'\n');shutil.copy2(__file__,out/'runners'/Path(__file__).name);print(json.dumps({'changedJavaPaths':java,'productionCodeChanged':False}))
