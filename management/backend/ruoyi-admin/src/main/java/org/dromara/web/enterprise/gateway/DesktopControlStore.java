package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseSessions.DesktopOrigin;
import org.dromara.web.enterprise.control.v1.Result;
import org.redisson.api.RScript;
import org.redisson.api.RTopic;
import org.redisson.api.RedissonClient;
import org.redisson.client.codec.StringCodec;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

import java.util.*;
import java.util.function.Consumer;

import static org.redisson.api.RScript.Mode.READ_WRITE;
import static org.redisson.api.RScript.ReturnType.LONG;

/** The gateway owns revocations. Redis holds only live stream ownership and short-lived receipts. */
@Component
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled","spring.grpc.server.enabled"},havingValue="true")
final class DesktopControlStore {
    static final int LEASE_SECONDS=30;
    static final int HEARTBEAT_SECONDS=10;
    private final RedissonClient redis;
    private final RScript script;
    private final RTopic notices;

    DesktopControlStore(RedissonClient redis) {
        this.redis=redis;
        script=redis.getScript(StringCodec.INSTANCE);
        notices=redis.getTopic("desktop:channel:v1",StringCodec.INSTANCE);
    }

    record Connection(DesktopOrigin origin, String generation, boolean supported) {
        String key() { return origin.reference(); }
        String scope() { return origin.enterpriseId(); }
        String owner() { return generation+"|"+origin.userId()+"|"+(supported?"1":"0"); }
    }

    record Notice(String enterprise, String item, String operation, String revision) {
        String encode() { return String.join("|",enterprise,item,operation,revision); }
    }

    record Receipt(String session, long user, String state, long timestamp, String reason) {}
    record Snapshot(String item, String revision, long created, List<Receipt> receipts) {}

    private static String prefix(String enterprise) { return "desktop:control:{"+enterprise+"}:"; }
    private static String online(String enterprise) { return prefix(enterprise)+"online"; }
    private static String expiry(String enterprise) { return prefix(enterprise)+"expiry"; }
    private static String operation(String enterprise, String id) { return prefix(enterprise)+"operation:"+id; }

    private static final String CLOCK="""
        local now = redis.call('time')
        local ms = now[1] * 1000 + math.floor(now[2] / 1000)
        """;
    private static final String LIVE=CLOCK+"""
        local old = redis.call('hget',KEYS[1],ARGV[1])
        if ARGV[3] ~= 'open' and old ~= ARGV[2] then return nil end
        if ARGV[3] == 'close' then
            redis.call('hdel',KEYS[1],ARGV[1])
            redis.call('zrem',KEYS[2],ARGV[1])
            return 'ok'
        end
        if ARGV[3] ~= 'open' and tonumber(redis.call('zscore',KEYS[2],ARGV[1]) or '0') <= ms then return nil end
        if ARGV[3] == 'check' then return 'ok' end
        -- With at least one active desktop the keys never expire. Reclaim a
        -- bounded number of abandoned sessions without a periodic sweeper.
        if ARGV[3] == 'open' then
            local stale = redis.call('zrangebyscore',KEYS[2],'-inf',ms,'LIMIT',0,32)
            for _,id in ipairs(stale) do
                redis.call('hdel',KEYS[1],id)
                redis.call('zrem',KEYS[2],id)
            end
        end
        local ttl = tonumber(ARGV[4])
        redis.call('hset',KEYS[1],ARGV[1],ARGV[2])
        redis.call('zadd',KEYS[2],ms+ttl,ARGV[1])
        redis.call('pexpire',KEYS[1],ttl*2)
        redis.call('pexpire',KEYS[2],ttl*2)
        local last = redis.call('zrevrange',KEYS[3],0,0)[1] or ''
        return last..':'..redis.call('zcard',KEYS[3])
        """;

    // Piggyback the latest receipt roster marker on the existing heartbeat.
    // A dropped pub/sub message must also reach clients with no installed items.
    private String live(Connection connection,String action) {
        String scope=connection.scope();
        return script.eval(READ_WRITE,LIVE,RScript.ReturnType.VALUE,
            List.of(online(scope),expiry(scope),prefix(scope)+"recent"),
            connection.key(),connection.owner(),action,Integer.toString(LEASE_SECONDS*1000));
    }

    String open(Connection connection) { return live(connection,"open"); }
    void close(Connection connection) { live(connection,"close"); }
    String renew(Connection connection) { return live(connection,"heartbeat"); }
    boolean current(Connection connection) { return live(connection,"check")!=null; }

    private static final String CAPTURE=CLOCK+"""
        local prior = redis.call('hget',KEYS[3],'_target')
        if prior then
            if prior == ARGV[1] then return 1 end
            return 0
        end
        redis.call('hset',KEYS[3],'_target',ARGV[1],'_started',tostring(ms),'_item',ARGV[2])
        local clients = redis.call('zrangebyscore',KEYS[2],'('..ms,'+inf')
        for _,id in ipairs(clients) do
            local owner = redis.call('hget',KEYS[1],id)
            if owner then
                local user,supported = string.match(owner,'^[^|]+|(%d+)|([01])$')
                local state = supported == '1' and 'UNCONFIRMED' or 'UNSUPPORTED'
                redis.call('hset',KEYS[3],id,user..'|0|'..state..'|'..ms..'|')
            end
        end
        redis.call('expire',KEYS[3],86400)
        return 1
        """;

    boolean capture(String enterprise, String id, String item, String target) {
        Long captured=script.eval(READ_WRITE,CAPTURE,LONG,
            List.of(online(enterprise),expiry(enterprise),operation(enterprise,id)),target,item);
        return Long.valueOf(1).equals(captured);
    }

    private static final String ACTIVATE=CLOCK+"""
        if redis.call('hget',KEYS[1],'_item') ~= ARGV[1] then return 0 end
        local previous = redis.call('hget',KEYS[1],'_revision')
        if previous and previous ~= ARGV[2] then return 0 end
        redis.call('hset',KEYS[1],'_revision',ARGV[2])
        redis.call('zremrangebyscore',KEYS[2],'-inf',ms-86400000)
        redis.call('zadd',KEYS[2],'NX',ms,ARGV[3])
        redis.call('expire',KEYS[2],86400)
        return 1
        """;

    boolean activate(Notice event) {
        Long committed=script.eval(READ_WRITE,ACTIVATE,LONG,
            List.of(operation(event.enterprise(),event.operation()),prefix(event.enterprise())+"recent"),
            event.item(),event.revision(),event.operation());
        return Long.valueOf(1).equals(committed);
    }

    private static final String RECORD=CLOCK+"""
        if redis.call('hget',KEYS[1],ARGV[1]) ~= ARGV[2] or
           tonumber(redis.call('zscore',KEYS[2],ARGV[1]) or '0') <= ms then return -1 end
        -- The policy can arrive before activation. Retry only if this session
        -- belongs to a captured but not yet committed roster. A terminal ACK
        -- does not add an offline or newly signed-in device to that roster.
        local entry = redis.call('hget',KEYS[3],ARGV[1])
        if not entry then return 1 end
        local revision = redis.call('hget',KEYS[3],'_revision')
        if not revision then return 0 end
        if revision ~= ARGV[3] then return 1 end
        local user,seq,state = string.match(entry,'^(%d+)|(%d+)|([^|]+)|')
        if user ~= ARGV[7] then return -1 end
        if tonumber(ARGV[4]) <= tonumber(seq) then return 1 end
        if state ~= 'UNCONFIRMED' and state ~= 'WAITING' then return 1 end
        if state == 'WAITING' and (ARGV[5] == 'NOT_INSTALLED' or ARGV[5] == 'UNSUPPORTED') then return 1 end
        redis.call('hset',KEYS[3],ARGV[1],user..'|'..ARGV[4]..'|'..ARGV[5]..'|'..ms..'|'..ARGV[6])
        return 1
        """;

    long record(Connection connection, Result result) {
        return script.eval(READ_WRITE,RECORD,LONG,List.of(online(connection.scope()),expiry(connection.scope()),
            operation(connection.scope(),result.getOperationId())),connection.key(),connection.owner(),
            Long.toUnsignedString(result.getRevocationRevision()),Integer.toString(result.getSequence()),
            result.getOutcome().name(),result.getReasonCode(),Long.toString(connection.origin().userId()));
    }

    Snapshot snapshot(String enterprise,String id) {
        var data=redis.<String,String>getMap(operation(enterprise,id),StringCodec.INSTANCE).readAllMap();
        if (!data.containsKey("_revision")) return null;
        var result=data.entrySet().stream().filter(e->!e.getKey().startsWith("_")).sorted(Map.Entry.comparingByKey())
            .map(e->{
                String[] fields=e.getValue().split("[|]",-1);
                return new Receipt(e.getKey(),Long.parseLong(fields[0]),fields[2],Long.parseLong(fields[3]),fields[4]);
            }).toList();
        return new Snapshot(data.get("_item"),data.get("_revision"),Long.parseLong(data.get("_started")),result);
    }

    List<Notice> pending(Connection connection) {
        String enterprise=connection.scope();
        var recent=redis.<String>getScoredSortedSet(prefix(enterprise)+"recent",StringCodec.INSTANCE).readAll();
        if (recent.isEmpty()) return List.of();
        var batch=redis.createBatch();
        for (String id:recent) {
            batch.<String,String>getMap(operation(enterprise,id),StringCodec.INSTANCE)
                .getAllAsync(Set.of("_revision","_item",connection.key()));
        }
        var rows=batch.execute().getResponses().iterator();
        var pending=new ArrayList<Notice>();
        for (String id:recent) {
            if (rows.next() instanceof Map<?,?> values && values.get(connection.key()) instanceof String status
                && (status.contains("|UNCONFIRMED|") || status.contains("|WAITING|"))
                && values.get("_revision") instanceof String rev && values.get("_item") instanceof String item)
                pending.add(new Notice(enterprise,item,id,rev));
        }
        return pending;
    }

    int subscribe(Consumer<Notice> listener) {
        return notices.addListener(String.class,(topic,raw)->{
            String[] fields=raw.split("[|]",-1);
            if (fields.length==4) listener.accept(new Notice(fields[0],fields[1],fields[2],fields[3]));
        });
    }

    void publish(Notice event) { notices.publish(event.encode()); }
    void unsubscribe(int id) { notices.removeListener(id); }
}
