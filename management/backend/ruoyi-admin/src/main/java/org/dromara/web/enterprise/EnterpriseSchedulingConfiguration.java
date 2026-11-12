package org.dromara.web.enterprise;

import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Configuration;
import org.springframework.scheduling.annotation.EnableScheduling;

/** 企业存量清理使用 Spring 定时调度，独立于 Snail Job。 */
@Configuration(proxyBeanMethods = false)
@ConditionalOnProperty(name = "enterprise.enabled", havingValue = "true")
@EnableScheduling
public class EnterpriseSchedulingConfiguration {
}
