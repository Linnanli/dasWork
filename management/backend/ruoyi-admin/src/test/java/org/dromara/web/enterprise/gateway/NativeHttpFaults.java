package org.dromara.web.enterprise.gateway;

import com.sun.net.httpserver.HttpsConfigurator;
import com.sun.net.httpserver.HttpsExchange;
import com.sun.net.httpserver.HttpsServer;
import org.dromara.web.enterprise.deployment.DeploymentTestTls;
import tools.jackson.databind.json.JsonMapper;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;
import java.io.IOException;
import java.net.*;
import java.net.http.*;
import java.nio.file.Files;
import java.security.KeyStore;
import java.time.Duration;
import java.util.Map;
import java.util.Arrays;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import java.util.function.Supplier;

/** Real TLS transport to the pinned image, with faults at explicit dispatch boundaries. */
final class NativeHttpFaults implements AutoCloseable {
    enum Fault { REJECT_REQUEST, LOSE_ACK, DELAY_SEND, REJECT_HANDSHAKE }
    record KeyFault(String key, Fault fault, AtomicInteger remaining) { }
    private static final JsonMapper JSON = JsonMapper.builder().build();
    private final ExecutorService workers = Executors.newVirtualThreadPerTaskExecutor();
    private final HttpsServer proxy;
    private final ServerSocket front;
    private final AtomicReference<KeyFault> keyFault = new AtomicReference<>();
    private final AtomicReference<Fault> nextCreatedTeam = new AtomicReference<>();
    private final AtomicReference<TeamFault> teamFault = new AtomicReference<>();
    private final AtomicReference<String> lostCreation = new AtomicReference<>();
    private final AtomicBoolean rejectNextHandshake = new AtomicBoolean();
    private final AtomicReference<HttpRequest> delayed = new AtomicReference<>();
    private final AtomicInteger faultCount = new AtomicInteger();
    private final Supplier<URI> origin;
    private final HttpClient client;

    private record TeamFault(String team, Fault fault, AtomicInteger updates) { }

    NativeHttpFaults(DeploymentTestTls tls, Supplier<URI> origin) {
        this.origin = origin;
        try {
            client = tls.client(null);
            var passwords = tls.password.toCharArray();
            var keys = KeyStore.getInstance("PKCS12");
            try (var input = Files.newInputStream(tls.server)) { keys.load(input, passwords); }
            var manager = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
            manager.init(keys, passwords);
            Arrays.fill(passwords, '\0');
            var ssl = SSLContext.getInstance("TLS");
            ssl.init(manager.getKeyManagers(), null, null);
            proxy = HttpsServer.create(new InetSocketAddress("127.0.0.1", 0), 32);
            proxy.setHttpsConfigurator(new HttpsConfigurator(ssl));
            proxy.setExecutor(workers);
            proxy.createContext("/", exchange -> forward((HttpsExchange) exchange));
            proxy.start();
            front = new ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"));
            workers.submit(this::accept);
        } catch (Exception failure) { throw new IllegalStateException("Cannot start native HTTP fault transport", failure); }
    }

    URI uri() { return URI.create("https://localhost:" + front.getLocalPort()); }
    int count() { return faultCount.get(); }
    void next(String key, Fault fault, int count) { keyFault.set(new KeyFault(key, fault, new AtomicInteger(count))); }

    void firstUpdateOfNextCreatedTeam(Fault fault) {
        if (!nextCreatedTeam.compareAndSet(null, fault)) throw new IllegalStateException("Team creation fault already armed");
    }

    int teamUpdates(String team) {
        var rule = teamFault.get();
        if (rule == null || !team.equals(rule.team())) throw new IllegalStateException("No update counter for this Team");
        return rule.updates().get();
    }

    void loseCreationAcknowledgment(String deployment) { lostCreation.set(deployment); }

    void deliverDelayed() throws Exception {
        var request = delayed.getAndSet(null);
        if (request == null || client.send(request, HttpResponse.BodyHandlers.discarding()).statusCode() != 200)
            throw new IllegalStateException("Delayed native write did not complete");
    }

    private void accept() {
        while (!front.isClosed()) try {
            var socket = front.accept();
            if (rejectNextHandshake.getAndSet(false)) { faultCount.incrementAndGet(); socket.close(); }
            else workers.submit(() -> tunnel(socket));
        } catch (IOException closed) { return; }
    }

    private void tunnel(Socket incoming) {
        try (incoming; var outgoing = new Socket("127.0.0.1", proxy.getAddress().getPort())) {
            var upload = workers.submit(() -> transfer(incoming, outgoing));
            transfer(outgoing, incoming);
            upload.cancel(true);
        } catch (IOException ignored) { }
    }

    private static void transfer(Socket input, Socket output) {
        try { input.getInputStream().transferTo(output.getOutputStream()); output.shutdownOutput(); }
        catch (IOException ignored) { }
    }

    private void forward(HttpsExchange exchange) throws IOException {
        try (exchange) {
            byte[] body = exchange.getRequestBody().readAllBytes();
            var path = exchange.getRequestURI();
            var active = keyFault.get();
            Fault fault = null;
            if (active != null && active.remaining().get() > 0) {
                if (active.fault() == Fault.REJECT_HANDSHAKE) {
                    if (path.getPath().equals("/key/list") && path.getQuery() != null
                        && path.getQuery().startsWith("key_alias=dw-session-" + active.key() + "&")) fault = active.fault();
                } else if (path.getPath().equals("/key/update") && body.length > 0
                    && active.key().equals(JSON.readValue(body, Map.class).get("key"))) fault = active.fault();
            }
            if (fault != null) active.remaining().decrementAndGet();
            // Creation now publishes the Team before the create response reaches the test.
            if (path.getPath().equals("/team/new")) {
                var planned = nextCreatedTeam.getAndSet(null);
                if (planned != null) {
                    String teamId = JSON.readValue(body, Map.class).get("team_id").toString();
                    teamFault.set(new TeamFault(teamId, planned, new AtomicInteger()));
                }
            }
            var team = teamFault.get();
            boolean trackedTeamUpdate = team != null && path.getPath().equals("/team/update") && body.length > 0
                && team.team().equals(JSON.readValue(body, Map.class).get("team_id"));
            if (trackedTeamUpdate && team.updates().incrementAndGet() == 1) fault = team.fault();
            var lost = lostCreation.get();
            boolean loseCreation = lost != null && path.getPath().equals("/model/new") && body.length > 0
                && JSON.readValue(body, Map.class).get("model_info") instanceof Map<?, ?> info && lost.equals(info.get("id"))
                && lostCreation.compareAndSet(lost, null);
            if (fault == Fault.REJECT_REQUEST) {
                @SuppressWarnings("unchecked") Map<String, Object> invalid = JSON.readValue(body, Map.class);
                invalid.put("blocked", "invalid-boolean");
                body = JSON.writeValueAsBytes(invalid);
            }
            var request = HttpRequest.newBuilder(origin.get().resolve(path)).timeout(Duration.ofSeconds(30))
                .header("Authorization", exchange.getRequestHeaders().getFirst("Authorization"))
                .header("Content-Type", "application/json").method(exchange.getRequestMethod(),
                    body.length == 0 ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofByteArray(body)).build();
            if (fault == Fault.DELAY_SEND) { delayed.set(request); faultCount.incrementAndGet(); return; }
            var result = client.send(request, HttpResponse.BodyHandlers.ofByteArray());
            if (loseCreation) {
                if (result.statusCode() >= 300) throw new IOException("Expected the deployment to commit before losing its HTTP reply");
                faultCount.incrementAndGet();
                return;
            }
            if (fault == Fault.LOSE_ACK) {
                if (trackedTeamUpdate && result.statusCode() != 200) throw new IOException("Expected the Team update to commit before losing its HTTP reply");
                faultCount.incrementAndGet();
                return;
            }
            if (fault == Fault.REJECT_REQUEST) { if (result.statusCode() != 422) throw new IOException("Expected native request validation"); faultCount.incrementAndGet(); }
            if (fault == Fault.REJECT_HANDSHAKE) rejectNextHandshake.set(true);
            result.headers().firstValue("Content-Type").ifPresent(type -> exchange.getResponseHeaders().set("Content-Type", type));
            exchange.getResponseHeaders().set("Connection", "close");
            exchange.sendResponseHeaders(result.statusCode(), result.body().length == 0 ? -1 : result.body().length);
            exchange.getResponseBody().write(result.body());
        } catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); }
    }

    @Override public void close() throws IOException {
        front.close();
        proxy.stop(0);
        workers.shutdownNow();
        client.close();
    }
}
