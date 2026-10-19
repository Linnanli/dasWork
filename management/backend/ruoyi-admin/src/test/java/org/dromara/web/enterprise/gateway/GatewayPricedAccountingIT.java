package org.dromara.web.enterprise.gateway;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.model.ModelGrantPolicy;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import java.nio.charset.StandardCharsets;
import java.nio.file.Path;
import java.math.BigDecimal;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.gateway.GatewayAccountingService.*;
import static org.dromara.web.enterprise.gateway.GatewayPricedAccountingService.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real PG frozen pricing/evidence/pause, with explicitly synthetic admission/dispatch fixtures. */
@Tag("integration") @Testcontainers
class GatewayPricedAccountingIT {
    private static final String PASSWORD=UUID.randomUUID().toString();private static final JsonMapper JSON=JsonMapper.builder().build();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine")
        .withEnv("POSTGRES_DB","priced_test").withEnv("POSTGRES_USER","priced_test").withEnv("POSTGRES_PASSWORD",PASSWORD).withExposedPorts(5432)
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise/bootstrap.sh").toAbsolutePath().normalize()),"/docker-entrypoint-initdb.d/000-enterprise-bootstrap.sh")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    private JdbcTemplate jdbc;private EnterpriseStore store;private AiJson json;private GatewayAccountingService accounting;private GatewayPricedAccountingService priced;private String binding;
    @BeforeAll static void beans(){var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",JSON);new SpringUtil().postProcessBeanFactory(beans);}
    @BeforeEach void setup(){
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/priced_test","priced_test",PASSWORD);jdbc=new JdbcTemplate(data);
        jdbc.execute("truncate enterprise_ai_task,enterprise_ai_provider,enterprise_ai_budget_account,enterprise_ai_body_capacity,enterprise_ai_gateway_service_identity,enterprise_ai_acceptance_envelope restart identity cascade");
        store=new EnterpriseStore(jdbc,new DataSourceTransactionManager(data),new CommandDigest(JSON,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));json=new AiJson(JSON);
        accounting=new GatewayAccountingService(store,json,"CNY","Asia/Shanghai",true);priced=new GatewayPricedAccountingService(store,json,accounting,"CNY");
        store.tx(()->{new GatewayServiceIdentity(store).register(new GatewayServiceIdentity.Registration("gateway","gateway","b".repeat(64)));return null;});
        new GatewayAcceptanceEnvelope(store,"CNY").configure("synthetic","SYNTHETIC_PRICED_TEST","1",List.of("gateway"));
        accounting.configureCapacity(new Capacity(10000,1000,2000,60,30));accounting.configureAccount(new Scope(ScopeType.ENTERPRISE,"1"),"2026-10","1",0);binding=GatewayPricingFixture.setup(store,json);
    }
    @Test void originalPriceAndContextAreFrozenAndNewPriceCannotRetroactivelyChangeCost(){
        var request=request(WireProfile.CHAT_JSON,1);var receipt=priced.record(request);assertEquals(0,new BigDecimal("0.0028").compareTo(new BigDecimal(receipt.upperBound())));assertEquals(receipt,priced.record(request));
        store.tx(()->{GatewayPricingFixture.price(jdbc,json,2,"20","80");return null;});
        var second=priced.record(request(WireProfile.CHAT_JSON,2));assertEquals(0,new BigDecimal("0.028").compareTo(new BigDecimal(second.upperBound())));
        byte[] raw=chat(GatewayPricingFixture.CHAT_USAGE);save(receipt,raw);String event=uuid();var cost=priced.usage(receipt.attemptId(),event,"req-1",source(raw));assertEquals("0.000030120000",cost.observedCost());assertEquals(cost,priced.usage(receipt.attemptId(),event,"req-1",source(raw)));
        assertEquals(2L,count("enterprise_ai_attempt_pricing"));assertEquals(1L,count("enterprise_ai_usage_evidence"));
        code("GATEWAY_PRICE_CONTEXT_CONFLICT",()->priced.record(new PricedRequest(request.gatewayId(),request.exchangeId(),request.bindingId(),request.priceRevision(),WireProfile.CHAT_SSE,request.receivedAt(),request.body(),request.payloadHash(),request.responseBound(),request.organizationVersion(),request.organizationSnapshot(),request.scopes())));
    }
    @Test void durablePriceAndUsageCannotBeEditedAndWrongSqlEvidenceCannotReplaceOriginalTerminalHash(){
        var receipt=priced.record(request(WireProfile.CHAT_JSON,1));byte[] raw=chat(GatewayPricingFixture.CHAT_USAGE);save(receipt,raw);String event=uuid();priced.usage(receipt.attemptId(),event,"req-1",source(raw));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("update enterprise_ai_attempt_pricing set input_bound=1 where attempt_id=?::uuid",receipt.attemptId()));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_usage_evidence where attempt_id=?::uuid",receipt.attemptId()));
        String next=uuid();accounting.settleVerified(receipt.attemptId(),next,"0.00003012","response:"+"a".repeat(64));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("insert into enterprise_ai_usage_evidence(attempt_id,event_id,content_hash,provider_request_id,response_hash,terminal_sequence,captured_through,normalized_usage,observed_cost,cost_source,result) values(?::uuid,?::uuid,?,'req-1',?,0,?,'{}',0.00003012,'USAGE_PRICED','SETTLED')",receipt.attemptId(),next,"c".repeat(64),"a".repeat(64),raw.length));
        assertEquals(1L,count("enterprise_ai_usage_evidence"));
    }
    @Test void missingNormalizedPriceItemsRefuseBeforeAnyBudgetOrBodyFactIsCreated(){
        store.tx(()->{var original=json.read(jdbc.queryForObject("select snapshot::text from enterprise_ai_price_revision where model_id=200 and revision=1",String.class),org.dromara.web.enterprise.model.AiCatalogContracts.PriceView.class);
            var other=new org.dromara.web.enterprise.model.AiCatalogContracts.PriceView("11","2","1",original.currency(),original.items(),original.sourceRefs(),original.effectiveAt(),original.upperBoundProfileId(),original.upperBoundProfileVersion(),original.roundingProfile(),original.missingFields());
            jdbc.update("insert into enterprise_ai_price_revision(id,model_id,revision,model_revision,currency,effective_at,snapshot) values(11,200,2,1,'CNY',?,?::jsonb)",java.sql.Timestamp.from(GatewayPricingFixture.RECEIVED),json.write(other));return null;});
        code("GATEWAY_PRICE_CONTEXT_CONFLICT",()->priced.record(request(WireProfile.CHAT_JSON,2)));assertEquals(0L,count("enterprise_ai_attempt"));assertEquals(0L,count("enterprise_ai_body_chunk"));
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",BigDecimal.class).signum());
    }
    @Test void legacyRequestsCannotInventPricingContextAndIncompleteWireEvidenceRetainsOccupancy(){
        var request=request(WireProfile.CHAT_JSON,1);var legacy=accounting.recordReservation(new RecordedRequest(request.gatewayId(),request.exchangeId(),request.bindingId(),request.priceRevision(),"0.0028",request.receivedAt(),request.body(),request.payloadHash(),request.responseBound(),request.organizationVersion(),request.organizationSnapshot(),request.scopes()));
        code("GATEWAY_PRICE_CONTEXT_CONFLICT",()->priced.record(request));code("GATEWAY_PRICE_CONTEXT_UNAVAILABLE",()->priced.usage(legacy.attemptId(),uuid(),"req-1",source(new byte[]{1})));
        var receipt=priced.record(request(WireProfile.CHAT_SSE,1));byte[] raw=("data: "+GatewayProviderUsageTest.chat(true,GatewayPricingFixture.CHAT_USAGE,"stop")+"\n\n").getBytes(StandardCharsets.UTF_8);save(receipt,raw);
        var cost=priced.usage(receipt.attemptId(),uuid(),"req-1",source(raw));assertEquals("UNKNOWN",cost.result());assertNull(cost.observedCost());
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",BigDecimal.class).compareTo(new BigDecimal("0.0056")));
    }
    @Test void modelPauseSurvivesReconstructedServicesDeniesAllNewAttemptsAndAppearsInGrantPolicy(){
        var receipt=priced.record(request(WireProfile.CHAT_JSON,1));byte[] raw=chat(GatewayPricingFixture.CHAT_USAGE.replace("\"prompt_tokens\":10","\"prompt_tokens\":10000").replace("\"prompt_cache_miss_tokens\":7","\"prompt_cache_miss_tokens\":9997").replace("\"total_tokens\":12","\"total_tokens\":10002"));save(receipt,raw);
        assertEquals("REVIEW_REQUIRED",priced.usage(receipt.attemptId(),uuid(),"req-1",source(raw)).result());var restarted=new GatewayPricedAccountingService(store,json,new GatewayAccountingService(store,json,"CNY","Asia/Shanghai",true),"CNY");
        code("BILLING_MODEL_PAUSED",()->restarted.record(request(WireProfile.CHAT_JSON,1)));
        assertTrue(new ModelGrantPolicy(store,json,List.of()).snapshot().universe().get("200").stream().anyMatch(reason->reason.code().equals("BILLING_MODEL_PAUSED")));
        assertThrows(org.springframework.dao.DataAccessException.class,()->jdbc.update("delete from enterprise_ai_billing_model_pause where model_id=200"));assertEquals(1L,count("enterprise_ai_cost_anomaly"));
        assertEquals(0,jdbc.queryForObject("select reserved from enterprise_ai_acceptance_envelope",BigDecimal.class).compareTo(new BigDecimal("0.0028")));
    }
    @Test void gatewayCapacityInitializationWaitsForEnterpriseInstanceBeforeHoldingAiControl() throws Exception {
        jdbc.execute("truncate enterprise_ai_body_capacity cascade");
        try(var worker=Executors.newSingleThreadExecutor()){
            Future<?> result=store.tx(()->{store.lockInstance();var future=worker.submit(()->store.tx(()->{jdbc.queryForObject("select set_config('application_name','gateway-lock-order-test',true)",String.class);accounting.configureCapacity(new Capacity(10000,1000,2000,60,30));return null;}));
                long deadline=System.nanoTime()+TimeUnit.SECONDS.toNanos(5);boolean waiting=false;
                while(System.nanoTime()<deadline){jdbc.execute("select pg_stat_clear_snapshot()");if(jdbc.queryForObject("select count(*) from pg_stat_activity where application_name='gateway-lock-order-test' and wait_event_type='Lock'",Long.class)>0){waiting=true;break;}try{Thread.sleep(10);}catch(InterruptedException failure){Thread.currentThread().interrupt();throw new IllegalStateException(failure);}}
                assertTrue(waiting,"Gateway writer must wait on the held enterprise instance");jdbc.execute("set local lock_timeout='2s'");
                assertEquals(1,jdbc.queryForMap("select instance_id from enterprise_ai_control_state where instance_id=1 for update").get("instance_id") instanceof Number number?number.intValue():0);return future;});
            result.get(10,TimeUnit.SECONDS);assertEquals(10000L,jdbc.queryForObject("select limit_bytes from enterprise_ai_body_capacity",Long.class));
        }
    }
    private PricedRequest request(WireProfile wire,long revision){return GatewayPricingFixture.request(binding,"gateway",uuid(),wire,revision);}
    private void save(Receipt receipt,byte[] raw){jdbc.update("update enterprise_ai_attempt set dispatch_state='DISPATCHED' where id=?::uuid",receipt.attemptId());accounting.append(receipt.attemptId(),Direction.RESPONSE,0,0,raw,hash(raw),true);}
    private static byte[] chat(String usage){return GatewayProviderUsageTest.chat(false,usage,"stop").getBytes(StandardCharsets.UTF_8);}
    private static SourceReference source(byte[] raw){return new SourceReference(hash(raw),0L,(long)raw.length);}
    private long count(String table){return jdbc.queryForObject("select count(*) from "+table,Long.class);}
    private static String uuid(){return UUID.randomUUID().toString();}
    private static void code(String expected,Runnable action){assertEquals(expected,assertThrows(EnterpriseException.class,action::run).code());}
}
