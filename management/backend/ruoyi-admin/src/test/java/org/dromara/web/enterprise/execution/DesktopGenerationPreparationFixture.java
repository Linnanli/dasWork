package org.dromara.web.enterprise.execution;

import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.gateway.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import static org.mockito.Mockito.*;

/** Actual PG preparation, subject resolution and credential intent. Native observations remain explicit test fixtures. */
final class DesktopGenerationPreparationFixture {
    private DesktopGenerationPreparationFixture() { }
    static HistoricalDesktopGenerationPreparationFixture service(EnterpriseStore store,HistoricalTaskExecutionLimitFixture limits,AiJson json) {
        var beans=new DefaultListableBeanFactory();
        beans.registerSingleton("nativeBindings",new HistoricalNativeKeyBindingResolver(store,new NativeSubjectService(store,json,mock(NativeV1AdminAdapter.class)),mock(org.dromara.web.enterprise.model.NativeModelPermissionEffectivenessService.class)));
        beans.registerSingleton("nativeOwnership",new GatewayCredentialOwnership(store,"internal-source-fixture","https://native.fixture.invalid","e".repeat(64)));
        return new HistoricalDesktopGenerationPreparationFixture(store,limits,json,beans.getBeanProvider(HistoricalNativeKeyBindingResolver.class),beans.getBeanProvider(GatewayCredentialOwnership.class));
    }
}
