package org.dromara.web.enterprise.gateway;

import io.grpc.Status;
import io.grpc.stub.ServerCallStreamObserver;
import io.grpc.stub.StreamObserver;
import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.dromara.web.enterprise.EnterpriseSessions.DesktopOrigin;
import org.dromara.web.enterprise.control.v1.*;
import org.dromara.web.enterprise.gateway.DesktopControlStore.Connection;
import org.dromara.web.enterprise.gateway.DesktopControlStore.Notice;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.grpc.server.service.GrpcService;

import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

import static org.dromara.web.enterprise.gateway.DesktopControlStore.*;

@GrpcService(interceptors=DesktopControlAuth.class)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled","spring.grpc.server.enabled"},havingValue="true")
public final class DesktopControlService extends DesktopControlGrpc.DesktopControlImplBase {
    private static final Set<String> REASONS=Set.of("","INSTALL_CONFLICT","RUNTIME_UNVERIFIED","STORAGE_ERROR",
        "INCOMPATIBLE_RUNTIME","POLICY_UNAVAILABLE","GOAL_PAUSE_FAILED");
    private final DesktopControlStore store;
    private final EnterpriseSessions sessions;
    private final HubPolicyService policies;
    private final Map<String,Channel> channels=new ConcurrentHashMap<>();
    private final ExecutorService dispatcher=Executors.newVirtualThreadPerTaskExecutor();
    private final ScheduledExecutorService timeouts=Executors.newSingleThreadScheduledExecutor(
        Thread.ofPlatform().daemon().name("desktop-control-timeouts").factory());
    private int listener;

    DesktopControlService(DesktopControlStore store, EnterpriseSessions sessions, HubPolicyService policies) {
        this.store=store;
        this.sessions=sessions;
        this.policies=policies;
    }

    @PostConstruct
    void start() {
        listener=store.subscribe(event->{
            for (var channel:channels.values())
                if (channel.origin.enterpriseId().equals(event.enterprise())) dispatcher.execute(()->channel.push(event));
        });
    }

    @PreDestroy
    void stop() {
        store.unsubscribe(listener);
        timeouts.shutdownNow();
        channels.values().forEach(channel->channel.finish(Status.UNAVAILABLE));
        dispatcher.shutdown();
    }

    @Override
    public StreamObserver<ClientFrame> connect(StreamObserver<ServerFrame> out) {
        return new Channel(Objects.requireNonNull(DesktopControlAuth.ORIGIN.get()),(ServerCallStreamObserver<ServerFrame>)out);
    }

    private static void expect(boolean valid) {
        if (!valid) throw new IllegalArgumentException("Invalid desktop frame");
    }

    static PolicySnapshot decide(CheckPolicy check, HubPolicyService service) {
        expect(check.getRequestId().matches("[a-zA-Z0-9_-]{1,100}") && check.getItemsCount()>0 && check.getItemsCount()<=256);
        var ids=new LinkedHashSet<String>();
        for (var item:check.getItemsList()) {
            expect(item.getItemId().matches("[A-Za-z0-9_-]{1,128}") && ids.add(item.getItemId()));
            expect(item.getReleaseRef().isEmpty() || item.getReleaseRef().matches("[0-9a-f]{64}"));
        }
        var policies=service.check(ids);
        var response=PolicySnapshot.newBuilder().setRequestId(check.getRequestId());
        for (var item:check.getItemsList()) {
            var policy=policies.get(item.getItemId());
            var decision=org.dromara.web.enterprise.control.v1.Decision.newBuilder().setItemId(item.getItemId());
            if (policy!=null) {
                String installed=Long.toUnsignedString(item.getRevocationRevision());
                decision.setRevocationRevision(Long.parseUnsignedLong(policy.revision()))
                    .setOperationId(policy.operationId()).setCanUse(policy.allowsUse(installed))
                    .setCanInstall(!service.installationPaused() && policy.allowsInstall(installed,item.getReleaseRef()));
            }
            response.addItems(decision);
        }
        return response.build();
    }

    private final class Channel implements StreamObserver<ClientFrame> {
        private final DesktopOrigin origin;
        private final ServerCallStreamObserver<ServerFrame> out;
        private final AtomicBoolean closed=new AtomicBoolean();
        private volatile Connection connection;
        private volatile ScheduledFuture<?> deadline;
        private long heartbeat;
        private String rosterMarker;

        Channel(DesktopOrigin origin, ServerCallStreamObserver<ServerFrame> out) {
            this.origin=origin;
            this.out=out;
            out.setOnCancelHandler(()->finish(null));
            out.disableAutoRequest();
            expireIn(10);
            out.request(1);
        }

        private synchronized void expireIn(int seconds) {
            if (deadline!=null) deadline.cancel(false);
            if (!closed.get()) deadline=timeouts.schedule(()->dispatcher.execute(()->finish(Status.DEADLINE_EXCEEDED)),
                seconds,TimeUnit.SECONDS);
        }

        private boolean valid() {
            var live=sessions.readDesktopOrigin(origin.userId(),origin.authVersion(),origin.reference());
            return origin.equals(live) && !closed.get();
        }

        @Override
        public void onNext(ClientFrame frame) {
            if (closed.get()) return;
            try {
                if (!valid()) { finish(Status.UNAUTHENTICATED); return; }
                switch (frame.getBodyCase()) {
                    case HELLO -> hello(frame.getHello());
                    case HEARTBEAT -> beat(frame.getHeartbeat());
                    case CHECK_POLICY -> {
                        expect(connection!=null);
                        if (!connection.supported()) { finish(Status.FAILED_PRECONDITION); return; }
                        if (!store.current(connection)) { finish(Status.ABORTED); return; }
                        var snapshot=decide(frame.getCheckPolicy(),policies);
                        if (!valid() || !store.current(connection)) { finish(Status.ABORTED); return; }
                        send(ServerFrame.newBuilder().setPolicySnapshot(snapshot));
                    }
                    case RESULT -> receipt(frame.getResult());
                    default -> finish(Status.INVALID_ARGUMENT);
                }
                if (!closed.get()) out.request(1);
            } catch (IllegalArgumentException invalid) {
                finish(Status.INVALID_ARGUMENT);
            } catch (RuntimeException failure) {
                failed(failure);
            }
        }

        private void hello(Hello hello) {
            expect(connection==null && hello.getVersion().length()<=100 && !hello.getVersion().isBlank()
                && hello.getCapabilitiesCount()<=16);
            var opened=new Connection(origin,UUID.randomUUID().toString(),hello.getCapabilitiesList().contains("market.disable.v1"));
            rosterMarker=store.open(opened);
            connection=opened;
            if (closed.get()) { release(opened); return; }
            expireIn(LEASE_SECONDS);
            send(ServerFrame.newBuilder().setReady(Ready.newBuilder().setGeneration(opened.generation())
                .setHeartbeatSeconds(HEARTBEAT_SECONDS).setLeaseSeconds(LEASE_SECONDS)));
            channels.put(opened.generation(),this);
            if (closed.get()) { release(opened); return; }
            if (opened.supported()) store.pending(opened).forEach(this::push);
        }

        private void beat(Heartbeat beat) {
            expect(connection!=null && connection.generation().equals(beat.getGeneration())
                && Long.compareUnsigned(beat.getSequence(),heartbeat)>0);
            String latest=store.renew(connection);
            if (latest==null) { finish(Status.ABORTED); return; }
            heartbeat=beat.getSequence();
            expireIn(LEASE_SECONDS);
            // An idle desktop with no installations never asks for policy.
            // Return a bounded acknowledgement to keep the downstream proxy alive.
            send(ServerFrame.newBuilder().setHeartbeatAck(Heartbeat.newBuilder()
                .setGeneration(connection.generation()).setSequence(heartbeat)));
            if (connection.supported() && !latest.equals(rosterMarker)) {
                rosterMarker=latest;
                store.pending(connection).forEach(this::push);
            }
        }

        private void receipt(Result result) {
            expect(connection!=null && connection.supported() && result.getSequence()>0
                && result.getOperationId().matches("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")
                && result.getOutcome()!=Outcome.OUTCOME_UNSPECIFIED && result.getOutcome()!=Outcome.UNRECOGNIZED
                && REASONS.contains(result.getReasonCode()));
            long saved=store.record(connection,result);
            if (saved<0) { finish(Status.ABORTED); return; }
            if (saved>0) send(ServerFrame.newBuilder().setResultAck(ResultAck.newBuilder()
                .setOperationId(result.getOperationId()).setRevocationRevision(result.getRevocationRevision())
                .setSequence(result.getSequence())));
        }

        private void push(Notice event) {
            try {
                if (closed.get() || !origin.enterpriseId().equals(event.enterprise())) return;
                if (!valid() || !store.current(connection)) { finish(Status.ABORTED); return; }
                if (event.operation().isEmpty())
                    send(ServerFrame.newBuilder().setCatalogChanged(CatalogChanged.newBuilder().setItemId(event.item())));
                else if (connection.supported())
                    send(ServerFrame.newBuilder().setDisable(Disable.newBuilder().setItemId(event.item())
                        .setOperationId(event.operation()).setRevocationRevision(Long.parseUnsignedLong(event.revision()))));
            } catch (RuntimeException failure) {
                failed(failure);
            }
        }

        private void failed(RuntimeException failure) {
            if (failure instanceof EnterpriseException e && (e.status()==401 || e.status()==403)) finish(Status.UNAUTHENTICATED);
            else {
                LoggerFactory.getLogger(DesktopControlService.class).warn("Desktop stream unavailable ({})",
                    failure.getClass().getSimpleName());
                finish(Status.UNAVAILABLE);
            }
        }

        private synchronized void send(ServerFrame.Builder message) {
            if (closed.get()) return;
            if (out.isCancelled()) { finish(null); return; }
            if (!out.isReady()) { finish(Status.RESOURCE_EXHAUSTED); return; }
            out.onNext(message.build());
        }

        private void release(Connection active) {
            channels.remove(active.generation(),this);
            try { store.close(active); }
            catch (RuntimeException unavailable) {
                LoggerFactory.getLogger(DesktopControlService.class).warn("Desktop registration will expire by lease");
            }
        }

        private void finish(Status status) {
            if (!closed.compareAndSet(false,true)) return;
            try {
                synchronized(this) {
                    if (deadline!=null) deadline.cancel(false);
                    if (status!=null && !out.isCancelled()) {
                        if (status.isOk()) out.onCompleted();
                        else out.onError(status.asRuntimeException());
                    }
                }
            } finally {
                if (connection!=null) release(connection);
            }
        }

        @Override public void onError(Throwable error) { finish(null); }
        @Override public void onCompleted() { finish(Status.OK); }
    }
}
