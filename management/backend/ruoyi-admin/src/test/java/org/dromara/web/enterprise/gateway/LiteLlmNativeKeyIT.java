package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import org.dromara.web.enterprise.integration.AiJson;
import org.dromara.web.enterprise.command.CommandDigest;
import cn.hutool.extra.spring.SpringUtil;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import org.junit.jupiter.api.*;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.junit.jupiter.*;
import org.testcontainers.utility.MountableFile;
import tools.jackson.databind.json.JsonMapper;
import com.sun.net.httpserver.*;
import javax.net.ssl.*;
import java.net.*;
import java.net.http.*;
import java.nio.file.*;
import java.security.KeyStore;
import java.time.*;
import java.util.*;
import java.util.concurrent.atomic.*;
import static org.dromara.web.enterprise.gateway.LiteLlmAdminAdapter.*;
import static org.junit.jupiter.api.Assertions.*;

/** Actual pinned LiteLLM/PostgreSQL/TLS Key management. No Provider secret or model inference request. */
@Tag("integration") @Testcontainers @TestMethodOrder(MethodOrderer.OrderAnnotation.class)
class LiteLlmNativeKeyIT {
    private static final DeploymentTestTls TLS=new DeploymentTestTls();
    private static final String PASSWORD=UUID.randomUUID().toString(),MASTER="sk-"+UUID.randomUUID().toString(),SALT=UUID.randomUUID().toString();
    private static final JsonMapper MAPPER=JsonMapper.builder().build();private static final AiJson JSON=new AiJson(MAPPER);
    private static final Network NETWORK=Network.newNetwork();
    @Container static final GenericContainer<?> postgres=new GenericContainer<>("postgres:17-alpine").withNetwork(NETWORK).withNetworkAliases("key-postgres").withExposedPorts(5432)
        .withEnv("POSTGRES_DB","native_keys").withEnv("POSTGRES_USER","native_keys").withEnv("POSTGRES_PASSWORD",PASSWORD)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(5432))))
        .withCopyToContainer(MountableFile.forHostPath(Path.of("../../database/enterprise").toAbsolutePath().normalize()),"/opt/enterprise-database")
        .waitingFor(Wait.forLogMessage(".*database system is ready to accept connections.*\\n",2));
    @Container static final GenericContainer<?> litellm=new GenericContainer<>("ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500")
        .withNetwork(NETWORK).dependsOn(postgres).withExposedPorts(4000)
        .withCreateContainerCmdModifier(c->c.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(4000))))
        .withEnv("DATABASE_URL","postgresql://native_keys:"+PASSWORD+"@key-postgres:5432/native_keys")
        .withEnv("LITELLM_MASTER_KEY",MASTER).withEnv("LITELLM_SALT_KEY",SALT).withEnv("LITELLM_LOCAL_MODEL_COST_MAP","True").withEnv("LITELLM_TELEMETRY","False")
        .withCopyToContainer(MountableFile.forHostPath(configuration()),"/tests/config.yaml")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.key")),"/tests/server.key")
        .withCopyToContainer(MountableFile.forHostPath(TLS.root.resolve("server.crt")),"/tests/server.crt")
        .withCommand("--config","/tests/config.yaml","--host","0.0.0.0","--port","4000","--num_workers","1","--ssl_keyfile_path","/tests/server.key","--ssl_certfile_path","/tests/server.crt")
        .waitingFor(Wait.forLogMessage(".*Application startup complete.*\\n",1).withStartupTimeout(Duration.ofMinutes(3)));
    private static Specification expirySpec;private static NativeKey expiryMetadata;private static char[] expiryMaterial;
    private static GatewayBindingLeaseService leases;private static GatewayBindingLeaseService.Lease expiryLease;
    @BeforeAll static void enterpriseLeaseOwner() throws Exception {
        assertEquals(0,postgres.execInContainer("createdb","-U","native_keys","binding_expiry").getExitCode());
        var migration=postgres.execInContainer("bash","-c","POSTGRES_DB=binding_expiry bash /opt/enterprise-database/bootstrap.sh");assertEquals(0,migration.getExitCode(),migration.getStderr());
        var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",MAPPER);new SpringUtil().postProcessBeanFactory(beans);
        var data=new DriverManagerDataSource("jdbc:postgresql://"+postgres.getHost()+":"+postgres.getMappedPort(5432)+"/binding_expiry","native_keys",PASSWORD);
        var store=new EnterpriseStore(new JdbcTemplate(data),new DataSourceTransactionManager(data),new CommandDigest(MAPPER,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        leases=new GatewayBindingLeaseService(store,JSON);expiryLease=leases.issue(GatewayPricingFixture.setup(store,JSON),UUID.randomUUID().toString());
    }
    @AfterAll static void close() throws Exception {if(expiryMaterial!=null)Arrays.fill(expiryMaterial,'\0');litellm.stop();postgres.stop();TLS.close();NETWORK.close();}
    @Test @Order(1) void nativeCreateHasFixedFiveMinuteExpiryNonemptyMappingAndNoManagementAuthority() throws Exception {
        expirySpec=new Specification(UUID.randomUUID().toString(),expiryLease.bindingId(),"m-200-r-1",Protocol.RESPONSES);Instant before=Instant.now();
        adapter().generate(expirySpec,(metadata,key)->{expiryMetadata=metadata;expiryMaterial=key.clone();assertFalse(metadata.toString().contains(new String(key)));});
        assertTrue(expiryMetadata.expiresAt().isAfter(before.plusSeconds(299)));assertTrue(expiryMetadata.expiresAt().isBefore(Instant.now().plusSeconds(301)));
        assertEquals(Optional.of(expiryMetadata),adapter().lookup(expirySpec));
        assertEquals(403,withKey(expiryMaterial,"/key/list").statusCode());
    }
    @Test @Order(2) void exactAliasLookupDoesNotCaptureOtherBindingsAndHashDeletionIsVerified() throws Exception {
        var specification=spec(Protocol.CHAT);AtomicReference<NativeKey> value=new AtomicReference<>();adapter().generate(specification,(metadata,key)->value.set(metadata));
        assertTrue(adapter().lookup(spec(Protocol.CHAT)).isEmpty());assertTrue(adapter().lookup(expirySpec).isPresent());
        assertTrue(adapter().delete(specification,value.get().fingerprint()));assertTrue(adapter().lookup(specification).isEmpty());assertTrue(adapter().delete(specification,value.get().fingerprint()));
        assertTrue(adapter().lookup(expirySpec).isPresent());
    }
    @Test @Order(3) void wrongCertificatePinRejectsBeforeAnyCreateRequest() throws Exception {
        var specification=spec(Protocol.RESPONSES);var wrong=new LiteLlmAdminAdapter(origin(),TLS.client(null).sslContext(),"0".repeat(64),MASTER.toCharArray(),JSON);
        assertEquals("NATIVE_CREDENTIAL_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->wrong.generate(specification,(metadata,key)->fail())).code());assertTrue(adapter().lookup(specification).isEmpty());
    }
    @Test @Order(4) void acceptedCreateWithLostReplyIsQueriedAndNotAutomaticallyRetried() throws Exception {
        var specification=spec(Protocol.RESPONSES);var requests=new AtomicInteger();
        HttpsServer proxy=proxy(exchange->{try {
            requests.incrementAndGet();byte[] body=exchange.getRequestBody().readAllBytes();
            var forwarded=HttpRequest.newBuilder(origin().resolve(exchange.getRequestURI())).header("Authorization","Bearer "+MASTER).header("Content-Type","application/json")
                .timeout(Duration.ofSeconds(10)).method(exchange.getRequestMethod(),HttpRequest.BodyPublishers.ofByteArray(body)).build();
            assertEquals(200,TLS.client(null).send(forwarded,HttpResponse.BodyHandlers.discarding()).statusCode());
            // Actual native create committed; drop the entire management response at this separate transport boundary.
        }catch(Exception failure){throw new java.io.IOException("Synthetic transport boundary failed");}finally{exchange.close();}});
        try {var broken=adapter(URI.create("https://localhost:"+proxy.getAddress().getPort()));
            assertEquals("NATIVE_CREDENTIAL_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->broken.generate(specification,(metadata,key)->fail())).code());
            assertEquals(1,requests.get());var original=adapter().lookup(specification).orElseThrow();assertEquals(Optional.of(original),adapter().lookup(specification));
            assertEquals(1,requests.get());assertTrue(adapter().delete(specification,original.fingerprint()));
        }finally{proxy.stop(0);}
    }
    @Test @Order(5) void managementRedirectIsRejectedWithoutFollowingOrRepeatingPost() throws Exception {
        var specification=spec(Protocol.RESPONSES);var count=new AtomicInteger();HttpsServer server=proxy(exchange->{count.incrementAndGet();byte[] body="{}".getBytes(java.nio.charset.StandardCharsets.UTF_8);
            exchange.getResponseHeaders().set("Content-Type","application/json");exchange.getResponseHeaders().set("Location",origin().resolve("/key/generate").toString());exchange.sendResponseHeaders(307,body.length);exchange.getResponseBody().write(body);exchange.close();});
        try {assertThrows(EnterpriseException.class,()->adapter(URI.create("https://localhost:"+server.getAddress().getPort())).generate(specification,(metadata,key)->fail()));assertEquals(1,count.get());assertTrue(adapter().lookup(specification).isEmpty());}finally{server.stop(0);}
    }
    @Test @Order(6) void actualNativeKeyStopsAuthenticatingAtOriginalFiveMinuteExpiry() throws Exception {
        assertNotNull(expiryMetadata);Instant deadline=expiryMetadata.expiresAt().plusSeconds(2);
        while(Instant.now().isBefore(deadline))Thread.sleep(Math.min(1000,Math.max(1,Duration.between(Instant.now(),deadline).toMillis())));
        var rejected=withKey(expiryMaterial,"/key/list");assertEquals(401,rejected.statusCode());
        assertTrue(Instant.now().isAfter(expiryLease.expiresAt()));assertEquals("BINDING_LEASE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->leases.renew(expiryLease.id(),1)).code());
        assertEquals("EXPIRED",leases.expire(expiryLease.id()).state());assertEquals("BINDING_LEASE_UNAVAILABLE",assertThrows(EnterpriseException.class,()->leases.issue(expiryLease.bindingId(),expiryLease.id())).code());
        assertTrue(adapter().delete(expirySpec,expiryMetadata.fingerprint()));Arrays.fill(expiryMaterial,'\0');
    }
    @Test @Order(7) void slowManagementReplyCannotExtendAbsoluteDeadlineOrRetryCreate() throws Exception {
        var specification=spec(Protocol.RESPONSES);var requests=new AtomicInteger();var firstByte=new java.util.concurrent.CountDownLatch(1);var finished=new java.util.concurrent.CountDownLatch(1);
        HttpsServer server=proxy(exchange->{try{requests.incrementAndGet();exchange.getRequestBody().readAllBytes();exchange.getResponseHeaders().set("Content-Type","application/json");exchange.sendResponseHeaders(200,20);
            for(int i=0;i<8;i++){exchange.getResponseBody().write(' ');exchange.getResponseBody().flush();firstByte.countDown();Thread.sleep(2500);}
        }catch(InterruptedException interrupted){Thread.currentThread().interrupt();}catch(java.io.IOException closed){/* Deadline closes the client while the synthetic server is still dribbling. */}
        finally{exchange.close();finished.countDown();}});
        try{var bounded=adapter(URI.create("https://localhost:"+server.getAddress().getPort()));long started=System.nanoTime();
            assertEquals("NATIVE_CREDENTIAL_RESULT_UNKNOWN",assertThrows(EnterpriseException.class,()->bounded.generate(specification,(metadata,key)->fail())).code());
            double seconds=(System.nanoTime()-started)/1_000_000_000.0;assertEquals(0,firstByte.getCount());assertTrue(seconds>=8 && seconds<15,"Absolute request timeout: "+seconds);assertEquals(1,requests.get());assertTrue(adapter().lookup(specification).isEmpty());
        }finally{server.stop(0);assertTrue(finished.await(5,java.util.concurrent.TimeUnit.SECONDS));}
    }
    private static URI origin(){return URI.create("https://localhost:"+litellm.getMappedPort(4000));}
    private static Specification spec(Protocol protocol){return new Specification(UUID.randomUUID().toString(),UUID.randomUUID().toString(),"m-200-r-1",protocol);}
    private static LiteLlmAdminAdapter adapter() throws Exception{return adapter(origin());}
    private static LiteLlmAdminAdapter adapter(URI uri) throws Exception {try(var input=Files.newInputStream(TLS.root.resolve("server.crt"))){var certificate=java.security.cert.CertificateFactory.getInstance("X.509").generateCertificate(input);
        return new LiteLlmAdminAdapter(uri,TLS.client(null).sslContext(),GatewayServiceIdentity.fingerprint((java.security.cert.X509Certificate)certificate),MASTER.toCharArray(),JSON);}}
    private static HttpResponse<Void> withKey(char[] key,String path) throws Exception {return TLS.client(null).send(HttpRequest.newBuilder(origin().resolve(path)).header("Authorization","Bearer "+new String(key)).timeout(Duration.ofSeconds(10)).GET().build(),HttpResponse.BodyHandlers.discarding());}
    private static HttpsServer proxy(HttpHandler handler) throws Exception {
        KeyStore keys=KeyStore.getInstance("PKCS12");try(var input=Files.newInputStream(TLS.server)){keys.load(input,TLS.password.toCharArray());}var manager=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());manager.init(keys,TLS.password.toCharArray());
        var ssl=SSLContext.getInstance("TLS");ssl.init(manager.getKeyManagers(),null,new java.security.SecureRandom());var server=HttpsServer.create(new InetSocketAddress("localhost",0),0);
        server.setHttpsConfigurator(new HttpsConfigurator(ssl));server.createContext("/",handler);server.start();return server;
    }
    private static Path configuration(){try {Path path=TLS.root.resolve("native-key-config.yaml");Files.writeString(path,"""
        model_list:
          - model_name: m-200-r-1
            litellm_params:
              model: openai/offline-fixture
              api_base: https://127.0.0.1:1
              api_key: synthetic-no-inference-key
        general_settings:
          master_key: os.environ/LITELLM_MASTER_KEY
          background_health_checks: false
        litellm_settings:
          num_retries: 0
          telemetry: false
        """);return path;}catch(Exception failure){throw new IllegalStateException("Cannot create isolated native key configuration");}}
}
