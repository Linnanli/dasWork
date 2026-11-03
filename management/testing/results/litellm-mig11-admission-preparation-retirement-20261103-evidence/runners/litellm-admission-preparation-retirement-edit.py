from pathlib import Path
import importlib.util,shutil
root=Path('/Users/nallylin/Documents/code/dasCowork');stem='litellm-mig11-admission-preparation-retirement-20261103';out=root/'management/testing/results'/(stem+'-evidence')
spec=importlib.util.spec_from_file_location('methodhelper','/tmp/litellm-admission-scope-methods.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
main='management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/execution/';test='management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise/';name='ExecutionAdmissionPolicy'
p=root/(main+name+'.java');old=p.read_text();prepare=m.method(old,'prepare');record='    public record Admission(Profile profile,Scope scope,Instant checkedAt,Instant expiresAt) { }\n';assert old.count(record)==1
fixture='''package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseException;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import java.time.Instant;
import static org.dromara.web.enterprise.execution.ExecutionAdmissionPolicy.*;

/** Historical preparation only. Current production retains checks of original scopes, without creating new ones. */
public final class HistoricalExecutionAdmissionPolicyFixture {
'''+record+'''    public HistoricalExecutionAdmissionPolicyFixture(String profile) {
        Profile.valueOf(profile);
    }
'''+prepare+'\n'+m.method(old,'transaction')+'\n'+m.method(old,'unavailable')+'\n}\n'
fp=root/(test+'execution/HistoricalExecutionAdmissionPolicyFixture.java');assert not fp.exists();fp.write_text(fixture)
new=old.replace(record,'').replace(prepare+'\n','');comment='/** Server-owned admission scope. Main possession/business authority never becomes independent process evidence.\n * Callers must still verify the live session, signed intent, task, catalog, Key and budget before dispatch. */';assert comment in new;new=new.replace(comment,'/** Frozen legacy scope checks for retained original sent requests; no preparation or dispatch. */');p.write_text(new)
p=root/(test+'execution/HistoricalDesktopGenerationServiceFixture.java');s=p.read_text();s=s.replace('ExecutionAdmissionPolicy.Admission','HistoricalExecutionAdmissionPolicyFixture.Admission').replace('ExecutionAdmissionPolicy admissionPolicy','HistoricalExecutionAdmissionPolicyFixture admissionPolicy');p.write_text(s)
p=root/(test+'execution/HistoricalDesktopGenerationPreparationFixture.java');s=p.read_text();oldimport='import static org.dromara.web.enterprise.execution.ExecutionAdmissionPolicy.*;';assert oldimport in s;s=s.replace(oldimport,'import org.dromara.web.enterprise.execution.HistoricalExecutionAdmissionPolicyFixture.Admission;');p.write_text(s)
p=root/(test+'gateway/NativeTurnActivationIT.java');s=p.read_text();a='new HistoricalDesktopGenerationServiceFixture(store,main,instances,policy,models,JSON,limits,preparation)';assert s.count(a)==2;s=s.replace(a,'new HistoricalDesktopGenerationServiceFixture(store,main,instances,new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1"),models,JSON,limits,preparation)');a='new HistoricalDesktopGenerationServiceFixture(store,main,new ExecutionInstanceService(store,main),new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1"),catalog,JSON,limits,';assert s.count(a)==1;s=s.replace(a,a.replace('new ExecutionAdmissionPolicy(', 'new HistoricalExecutionAdmissionPolicyFixture('));p.write_text(s)
p=root/(test+'gateway/NativeDiagnosticWorkbenchEmployee.java');s=p.read_text();a='new HistoricalDesktopGenerationServiceFixture(store,sessions,instances,admission,models,json,limits,preparation)';assert s.count(a)==1;s=s.replace(a,a.replace(',admission,',',new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1"),'));p.write_text(s)
p=root/(test+'execution/DesktopGenerationPreparationIT.java');s=p.read_text();a='new HistoricalDesktopGenerationServiceFixture(store,sessions,new ExecutionInstanceService(store,sessions),new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1"),catalog,new AiJson(JSON),policy,preparation)';assert s.count(a)==1;s=s.replace(a,a.replace('new ExecutionAdmissionPolicy(', 'new HistoricalExecutionAdmissionPolicyFixture('));s=s.replace('ExecutionAdmissionPolicy.Admission','HistoricalExecutionAdmissionPolicyFixture.Admission');p.write_text(s)
p=root/(test+'execution/ExecutionAdmissionPolicyTest.java');s=p.read_text();a='    private ExecutionAdmissionPolicy business(){return new ExecutionAdmissionPolicy("TRUSTED_MAIN_V1");}';assert s.count(a)==1;s=s.replace(a,a+'\n    private HistoricalExecutionAdmissionPolicyFixture historical(){return new HistoricalExecutionAdmissionPolicyFixture("TRUSTED_MAIN_V1");}');s=s.replace('business().prepare(', 'historical().prepare(');s=s.replace('void businessScopeRetainsIdentityAndExpiry()', 'void historicalPreparationRetainsIdentityAndExpiryWhileCurrentChecksOriginal()');a='        assertThrows(IllegalStateException.class,()->historical().prepare(scope,now.plusSeconds(300)));';assert s.count(a)==1;s=s.replace(a,a+'\n        assertThrows(IllegalStateException.class,()->business().requireCurrent(scope,original()));');p.write_text(s)
shutil.copy2(__file__,out/'runners'/Path(__file__).name);print('Removed production preparation and Admission type; historical fixtures explicitly construct original scopes; retained policy checks unchanged')
