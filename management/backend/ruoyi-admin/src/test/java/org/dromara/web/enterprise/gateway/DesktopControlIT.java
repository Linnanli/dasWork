package org.dromara.web.enterprise.gateway;

import io.grpc.*;
import io.grpc.netty.NettyChannelBuilder;
import io.grpc.netty.NettyServerBuilder;
import io.grpc.stub.MetadataUtils;
import io.grpc.stub.StreamObserver;
import org.dromara.common.redis.handler.KeyPrefixHandler;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseSessions.DesktopOrigin;
import org.dromara.web.enterprise.control.v1.*;
import org.dromara.web.enterprise.gateway.DesktopControlStore.Notice;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.redisson.Redisson;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.redisson.config.Config;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

import java.net.InetSocketAddress;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@Tag("integration")
@Testcontainers
class DesktopControlIT {
    private static final String PASSWORD=UUID.randomUUID().toString();
    @Container static final GenericContainer<?> REDIS=new GenericContainer<>("redis:7.4-alpine").withExposedPorts(6379)
        .withCommand("redis-server","--requirepass",PASSWORD)
        .withCreateContainerCmdModifier(cmd->cmd.getHostConfig().withPortBindings(new com.github.dockerjava.api.model.PortBinding(
            com.github.dockerjava.api.model.Ports.Binding.bindIpAndPort("127.0.0.1",0),new com.github.dockerjava.api.model.ExposedPort(6379))));
    private static final String SCOPE=UUID.randomUUID().toString();
    private final EnterpriseSessions sessions=mock(EnterpriseSessions.class);
    private final HubPolicyService policies=mock(HubPolicyService.class);

    private String session(String scope) {
        String token=UUID.randomUUID().toString();
        var origin=new DesktopOrigin(UUID.randomUUID().toString(),scope,7,5,EnterpriseActor.NORMAL,Instant.now().plusSeconds(3600));
        when(sessions.authenticateDesktopChannel(token)).thenReturn(origin);
        when(sessions.readDesktopOrigin(7,5,origin.reference())).thenReturn(origin);
        return token;
    }

    private final class Node implements AutoCloseable {
        final RedissonClient redis;
        final DesktopControlStore store;
        final DesktopControlService service;
        final Server server;
        final ManagedChannel channel;

        Node() throws Exception {
            var config=new Config();
            config.setCodec(StringCodec.INSTANCE);
            config.useSingleServer().setNameMapper(new KeyPrefixHandler("market-it"))
                .setAddress("redis://"+REDIS.getHost()+":"+REDIS.getMappedPort(6379)).setPassword(PASSWORD)
                .setConnectionMinimumIdleSize(1).setConnectionPoolSize(4);
            redis=Redisson.create(config);
            store=new DesktopControlStore(redis);
            service=new DesktopControlService(store,sessions,policies);
            service.start();
            server=NettyServerBuilder.forAddress(new InetSocketAddress("127.0.0.1",0))
                .addService(ServerInterceptors.intercept(service,new DesktopControlAuth(sessions))).build().start();
            channel=NettyChannelBuilder.forAddress("127.0.0.1",server.getPort()).usePlaintext().build();
        }

        @Override public void close() throws Exception {
            channel.shutdownNow().awaitTermination(5,TimeUnit.SECONDS);
            server.shutdownNow().awaitTermination(5,TimeUnit.SECONDS);
            service.stop();
            redis.shutdown();
        }
    }

    private static final class App implements StreamObserver<ServerFrame> {
        final BlockingQueue<Object> received=new LinkedBlockingQueue<>();
        final StreamObserver<ClientFrame> stream;
        String generation;

        App(Node node, String token) {
            this(node,token,java.util.List.of("market.disable.v1"));
        }

        App(Node node, String token, java.util.List<String> capabilities) {
            Metadata auth=new Metadata();
            auth.put(Metadata.Key.of("authorization",Metadata.ASCII_STRING_MARSHALLER),"Bearer "+token);
            stream=DesktopControlGrpc.newStub(node.channel).withInterceptors(MetadataUtils.newAttachHeadersInterceptor(auth)).connect(this);
            stream.onNext(ClientFrame.newBuilder().setHello(Hello.newBuilder().setVersion("1")
                .addAllCapabilities(capabilities)).build());
        }

        App ready() throws Exception {
            generation=next().getReady().getGeneration();
            assertFalse(generation.isBlank());
            return this;
        }

        ServerFrame next() throws Exception { return assertInstanceOf(ServerFrame.class,received.poll(8,TimeUnit.SECONDS)); }
        void receipt(Notice notice, Outcome state, int seq) {
            stream.onNext(ClientFrame.newBuilder().setResult(Result.newBuilder().setOperationId(notice.operation())
                .setRevocationRevision(Long.parseLong(notice.revision())).setSequence(seq).setOutcome(state)).build());
        }
        void expectError(Status.Code code) throws Exception {
            assertEquals(code,Status.fromThrowable(assertInstanceOf(Throwable.class,received.poll(8,TimeUnit.SECONDS))).getCode());
        }
        @Override public void onNext(ServerFrame value) { received.add(value); }
        @Override public void onError(Throwable t) { received.add(t); }
        @Override public void onCompleted() { received.add("done"); }
    }

    @Test void clientsWithoutDisableSupportCannotRequestInstallationGrants() throws Exception {
        try (var node=new Node()) {
            var app=new App(node,session(UUID.randomUUID().toString()),java.util.List.of()).ready();
            app.stream.onNext(ClientFrame.newBuilder().setCheckPolicy(CheckPolicy.newBuilder()
                .setRequestId("check").addItems(Installation.newBuilder().setItemId("package"))).build());
            app.expectError(Status.Code.FAILED_PRECONDITION);
            org.mockito.Mockito.verifyNoInteractions(policies);
        }
    }

    @Test void expiredLeasesStayOutOfSnapshotsAndAreReclaimedOnTheNextLogin() throws Exception {
        String scope=UUID.randomUUID().toString();
        String prefix="desktop:control:{"+scope+"}:";
        try (var node=new Node()) {
            var origin=sessions.authenticateDesktopChannel(session(scope));
            var expired=new DesktopControlStore.Connection(origin,UUID.randomUUID().toString(),true);
            node.store.open(expired);
            node.redis.getScoredSortedSet(prefix+"expiry",StringCodec.INSTANCE).add(0,origin.reference());
            assertNull(node.store.renew(expired));
            var event=new Notice(scope,"item",UUID.randomUUID().toString(),"1");
            assertFalse(node.store.activate(event));
            assertTrue(node.store.capture(scope,event.operation(),event.item(),"release"));
            assertTrue(node.store.activate(event));
            assertTrue(node.store.snapshot(scope,event.operation()).receipts().isEmpty());
            var live=new DesktopControlStore.Connection(sessions.authenticateDesktopChannel(session(scope)),
                UUID.randomUUID().toString(),false);
            node.store.open(live);
            var keys=node.redis.getMap(prefix+"online",StringCodec.INSTANCE).readAllKeySet();
            assertEquals(Set.of(live.key()),keys);
            var next=new Notice(scope,"item",UUID.randomUUID().toString(),"2");
            assertTrue(node.store.capture(scope,next.operation(),next.item(),"release"));
            assertTrue(node.store.activate(next));
            assertEquals(Set.of("UNSUPPORTED"),states(node.store.snapshot(scope,next.operation())));
        }
    }

    @Test void heartbeatRepairsDroppedNotificationWithoutGrowingTheRoster() throws Exception {
        try (var a=new Node(); var b=new Node()) {
            String scope=UUID.randomUUID().toString();
            var earlier=new App(a,session(scope)).ready();
            var notice=new Notice(scope,"sample",UUID.randomUUID().toString(),"42");
            assertTrue(b.store.capture(scope,notice.operation(),notice.item(),"release"));
            assertTrue(b.store.activate(notice));
            // Deliberately omit publish. An empty installation list has no policy check.
            earlier.stream.onNext(ClientFrame.newBuilder().setHeartbeat(Heartbeat.newBuilder()
                .setGeneration(earlier.generation).setSequence(1)).build());
            var ack=earlier.next().getHeartbeatAck();
            assertEquals(earlier.generation,ack.getGeneration());
            assertEquals(1,ack.getSequence());
            assertEquals(notice.operation(),earlier.next().getDisable().getOperationId());
            var later=new App(b,session(scope)).ready();
            later.receipt(notice,Outcome.DISABLED,2);
            assertTrue(later.next().hasResultAck());
            var snapshot=a.store.snapshot(scope,notice.operation());
            assertEquals(1,snapshot.receipts().size());
            assertEquals(Set.of("UNCONFIRMED"),states(snapshot));
            earlier.receipt(notice,Outcome.NOT_INSTALLED,2);
            assertTrue(earlier.next().hasResultAck());
            assertEquals(Set.of("NOT_INSTALLED"),states(a.store.snapshot(scope,notice.operation())));
        }
    }

    @Test void realStreamsAndSharedRedisKeepTheOriginalRosterAcrossReconnects() throws Exception {
        String token=session(SCOPE), firstToken=session(SCOPE), other=session(UUID.randomUUID().toString());
        try (var a=new Node();var b=new Node()) {
            new App(a,UUID.randomUUID().toString()).expectError(Status.Code.UNAUTHENTICATED);
            var one=new App(a,firstToken).ready();
            var old=new App(b,token).ready();
            var outsider=new App(a,other).ready();
            var event=new Notice(SCOPE,"sample",UUID.randomUUID().toString(),"9007199254740993");
            assertTrue(a.store.capture(SCOPE,event.operation(),event.item(),"release"));
            assertFalse(b.store.capture(SCOPE,event.operation(),"other","different"));
            assertTrue(a.store.activate(event));
            a.store.publish(event);
            assertEquals(event.operation(),one.next().getDisable().getOperationId());
            assertEquals(event.revision(),Long.toUnsignedString(old.next().getDisable().getRevocationRevision()));
            one.receipt(event,Outcome.WAITING,1);
            assertEquals(1,one.next().getResultAck().getSequence());
            var reconnected=new App(a,token).ready();
            assertEquals(event.operation(),reconnected.next().getDisable().getOperationId());
            old.receipt(event,Outcome.DISABLED,1);
            old.expectError(Status.Code.ABORTED);
            var snapshot=b.store.snapshot(SCOPE,event.operation());
            assertEquals(2,snapshot.receipts().size());
            assertEquals(Set.of("WAITING","UNCONFIRMED"),states(snapshot));
            reconnected.receipt(event,Outcome.NOT_INSTALLED,1);
            assertTrue(reconnected.next().hasResultAck());
            one.receipt(event,Outcome.DISABLED,2);
            assertTrue(one.next().hasResultAck());
            one.receipt(event,Outcome.WAITING,1);
            assertTrue(one.next().hasResultAck());
            one.receipt(event,Outcome.FAILED,3);
            assertTrue(one.next().hasResultAck());
            assertEquals(Set.of("DISABLED","NOT_INSTALLED"),states(b.store.snapshot(SCOPE,event.operation())));
            assertNull(outsider.received.poll());
            assertNull(b.store.snapshot(UUID.randomUUID().toString(),event.operation()));
            var first=sessions.authenticateDesktopChannel(firstToken);
            when(sessions.readDesktopOrigin(7,5,first.reference())).thenThrow(new EnterpriseException("LOGOUT",401,""));
            one.stream.onNext(ClientFrame.newBuilder().setHeartbeat(Heartbeat.newBuilder()
                .setGeneration(one.generation).setSequence(1)).build());
            one.expectError(Status.Code.UNAUTHENTICATED);
        }
    }

    private static Set<String> states(DesktopControlStore.Snapshot snapshot) {
        var states=new HashSet<String>();
        snapshot.receipts().forEach(row->states.add(row.state()));
        return states;
    }
}
