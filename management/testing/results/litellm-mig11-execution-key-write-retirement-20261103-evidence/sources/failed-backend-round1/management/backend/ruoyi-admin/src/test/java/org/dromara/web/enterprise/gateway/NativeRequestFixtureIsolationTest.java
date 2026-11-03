package org.dromara.web.enterprise.gateway;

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
        assertTrue(application.getBeansOfType(HistoricalGatewayRequestHoldControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(HistoricalDesktopRequestHoldControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.HistoricalDesktopTaskControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.HistoricalDesktopCredentialReplacementControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.HistoricalDesktopReplacementKeyControllerFixture.class).isEmpty());
        assertTrue(application.getBeansOfType(org.dromara.web.enterprise.execution.HistoricalDesktopCredentialControllerFixture.class).isEmpty());
    }
    @TestComponent
    @Configuration(proxyBeanMethods=false)
    @ComponentScan(basePackages="org.dromara.web.enterprise",useDefaultFilters=false,
        includeFilters=@ComponentScan.Filter(type=FilterType.ASSIGNABLE_TYPE,classes={HistoricalGatewayRequestRegistrationControllerFixture.class,HistoricalDesktopRequestRegistrationControllerFixture.class,HistoricalGatewayRequestHoldControllerFixture.class,HistoricalDesktopRequestHoldControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopTaskControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopGenerationControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopCredentialReplacementControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopReplacementKeyControllerFixture.class,org.dromara.web.enterprise.execution.HistoricalDesktopCredentialControllerFixture.class}),
        excludeFilters=@ComponentScan.Filter(type=FilterType.CUSTOM,classes=TypeExcludeFilter.class))
    static class Scan { }
}
