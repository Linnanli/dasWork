from pathlib import Path
import re

root = Path('/Users/nallylin/Documents/code/dasCowork')
main = root / 'management/backend/ruoyi-admin/src/main/java/org/dromara/web/enterprise/credential'
test = root / 'management/backend/ruoyi-admin/src/test/java/org/dromara/web/enterprise'
source = (main / 'NativeProviderCredentialService.java').read_text()
assert 'public Accepted replace(' in source

# Keep historical construction and recovery exclusively in src/test.
name = 'HistoricalNativeProviderCredentialServiceFixture'
fixture = source[:source.index('    /** No operation registration')] + source[source.index('    public Accepted replace('):]
fixture = fixture.replace('NativeProviderCredentialService', name)
fixture = fixture.replace('import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n', '').replace('import org.springframework.stereotype.Service;\n', '')
fixture = fixture.replace('/** Direct native saves; legacy orchestration remains internal for historical reconciliation until its consumers exit. */\n@Service\n@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")', '/** Test-only historical intent/send setup. Never registered with Spring or packaged in the application. */')
fixture = fixture.replace(';private final NativeProviderIo providerIo;', ';')
fixture = fixture.replace(',NativeProviderIo providerIo)', ')').replace(';this.providerIo=providerIo;', ';')
fixture = fixture.replace('    static PreviewRequest preview(', '    public static PreviewRequest preview(')
target = test / 'credential' / (name + '.java')
assert not target.exists()
target.write_text(fixture)

# Preserve current save/current code byte-for-byte; only remove retired paths and dependencies.
current = source[:source.index('    public Accepted replace(')]
current += '    private NativeCredentialApiAdapter requireApi()' + source.split('    private NativeCredentialApiAdapter requireApi()', 1)[1].split('    private static String validate(', 1)[0] + '}\n'
current = current.replace('import org.dromara.web.enterprise.command.CommandDigest;\n', '').replace('import org.dromara.web.enterprise.model.ProviderConfigurationService;\n', '').replace('import java.util.concurrent.atomic.AtomicReference;\n', '').replace('import static org.dromara.web.enterprise.integration.AiContracts.*;\n', '')
current = current.replace('/** Direct native saves; legacy orchestration remains internal for historical reconciliation until its consumers exit. */', '/** Direct native credential save and current metadata; historical intent writes have exited production. */')
start = current.index('    private final EnterpriseStore store;')
end = current.index('    /** No operation registration', start)
current = current[:start] + '''    private final EnterpriseStore store;private final EnterpriseSessions sessions;
    private final ObjectProvider<NativeCredentialApiAdapter> api;private final NativeProviderIo providerIo;
    public NativeProviderCredentialService(EnterpriseStore store,EnterpriseSessions sessions,ObjectProvider<NativeCredentialApiAdapter> api,NativeProviderIo providerIo){
        this.store=store;this.sessions=sessions;this.api=api;this.providerIo=providerIo;
    }
''' + current[end:]
(main / 'NativeProviderCredentialService.java').write_text(current)

hmac_path = main / 'NativeSecretContentHmac.java'
hmac = hmac_path.read_text()
for line in ['import org.springframework.beans.factory.annotation.Value;\n', 'import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;\n', 'import org.springframework.stereotype.Component;\n', '@Component\n', '@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")\n']:
    assert line in hmac
    hmac = hmac.replace(line, '')
hmac = hmac.replace('/** Native-only irreversible content proof. Its key ring and canonical form never reuse legacy command/volume stamps. */', '/** Historical content-proof types and test utility; no Spring key-ring dependency for current credential saves. */')
hmac = hmac.replace('public NativeSecretContentHmac(@Value("${enterprise.native-secret-content.current-key-id:}") String current,\n                                   @Value("${enterprise.native-secret-content.keys:}") String entries)', 'public NativeSecretContentHmac(String current,String entries)')
assert '@Value' not in hmac
hmac_path.write_text(hmac)

direct = {
    'credential/NativeProviderCredentialSaveTest.java': ('store,new AiJson(JsonMapper.builder().build()),sessions,impacts,operations,hmac,intents,', 'store,sessions,'),
    'credential/NativeProviderCredentialSaveIT.java': ('store,new AiJson(MAPPER),mock(EnterpriseSessions.class),null,null,null,null,', 'store,mock(EnterpriseSessions.class),'),
    'credential/NativeProviderCredentialDeletionIT.java': ('store,json,sessions,null,null,null,null,', 'store,sessions,'),
    'model/NativeModelConfigurationIT.java': ('store,new AiJson(MAPPER),sessions,null,null,null,null,', 'store,sessions,'),
}
for rel, (old, new) in direct.items():
    p = test / rel
    text = p.read_text()
    assert text.count(old) == 1, rel
    text = text.replace(old, new)
    if rel.endswith('SaveTest.java'):
        for line in ['    private final AiImpactService impacts=mock(AiImpactService.class);\n', '    private final AiOperationService operations=mock(AiOperationService.class);\n', '    private final NativeSecretContentHmac hmac=mock(NativeSecretContentHmac.class);\n', '    private final NativeCredentialIntentRepository intents=mock(NativeCredentialIntentRepository.class);\n', 'import tools.jackson.databind.json.JsonMapper;\n']:
            assert line in text
            text = text.replace(line, '')
        text = text.replace('verifyNoInteractions(impacts,operations,hmac,intents);', '').replace('verifyNoInteractions(operations,hmac,intents);', '')
    p.write_text(text)

legacy = [
    'credential/NativeProviderCredentialFixture.java', 'credential/NativeProviderCredentialIT.java',
    'gateway/NativeExecutionCredentialIT.java', 'gateway/NativeSessionAccessIT.java',
    'gateway/NativeTurnActivationIT.java', 'gateway/NativeV1SourceContractIT.java',
    'model/ModelGrantIT.java', 'model/NativeModelRegistrationIT.java',
]
for rel in legacy:
    p = test / rel
    text = p.read_text()
    assert 'NativeProviderCredentialService' in text, rel
    text = text.replace('NativeProviderCredentialService', name)
    old = ',new org.dromara.web.enterprise.credential.NativeProviderIo(store))'
    assert text.count(old) == 1, rel
    text = text.replace(old, ')')
    if rel.endswith('NativeProviderCredentialFixture.java'):
        text = text.replace('/** Production credential intent/send guards with a synthetic native ACK; this never establishes serving adoption or model qualification. */', '/** Historical credential intent/send setup with a synthetic native ACK; never current serving or qualification evidence. */')
    if rel.endswith('NativeProviderCredentialIT.java'):
        text = text.replace('class NativeProviderCredentialIT {', '/** Historical intent/SQL coverage; currentWorker cases explicitly use the production retirement handler. */\nclass NativeProviderCredentialIT {')
        # Keep annotations on the class rather than on its Javadoc.
        text = text.replace('@Tag("integration") @Testcontainers\n/** Historical intent/SQL coverage; currentWorker cases explicitly use the production retirement handler. */', '/** Historical intent/SQL coverage; currentWorker cases explicitly use the production retirement handler. */\n@Tag("integration") @Testcontainers')
    p.write_text(text)
print('retired production orchestration, detached Spring HMAC configuration, updated 4 current and 8 historical test files')
