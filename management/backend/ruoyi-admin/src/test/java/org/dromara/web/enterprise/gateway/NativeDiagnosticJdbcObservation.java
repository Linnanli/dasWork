package org.dromara.web.enterprise.gateway;

import org.springframework.jdbc.datasource.DelegatingDataSource;
import javax.sql.DataSource;
import java.lang.reflect.*;
import java.sql.*;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.execution.ExecutionProof.hash;

/** Test-only slow-query timing. No SQL text, arguments, credentials or response data are retained. */
final class NativeDiagnosticJdbcObservation extends DelegatingDataSource {
    private record Transaction(long started,Instant observedAt,List<String> callers,AtomicLong queryCount,AtomicLong queryNanos,
        long cpuStarted,List<Map<String,Object>> admissionQueries) { }
    private static final java.lang.management.ThreadMXBean THREADS=java.lang.management.ManagementFactory.getThreadMXBean();
    private final boolean admissionProfile=Boolean.getBoolean("daswork.native.admission-profile");
    private final List<Map<String,Object>> records=new CopyOnWriteArrayList<>();
    private final AtomicInteger omitted=new AtomicInteger();
    private final List<Map<String,Object>> requestTransactions=new CopyOnWriteArrayList<>();
    private final AtomicInteger omittedRequestTransactions=new AtomicInteger();
    private final List<Map<String,Object>> admissionTransactions=new CopyOnWriteArrayList<>();
    private final AtomicInteger omittedAdmissionTransactions=new AtomicInteger();
    private final List<Map<String,Object>> connectionAcquisitions=new CopyOnWriteArrayList<>();
    private final AtomicInteger omittedConnectionAcquisitions=new AtomicInteger();
    private final java.util.concurrent.ConcurrentLinkedDeque<Map<String,Object>> recentRecords=new java.util.concurrent.ConcurrentLinkedDeque<>();
    private final AtomicInteger recentRecordCount=new AtomicInteger();
    private final boolean includeShortTransactions;
    private final int requestTransactionLimit;
    NativeDiagnosticJdbcObservation(DataSource delegate){this(delegate,false);}
    NativeDiagnosticJdbcObservation(DataSource delegate,boolean includeShortTransactions){this(delegate,includeShortTransactions,2048);}
    NativeDiagnosticJdbcObservation(DataSource delegate,boolean includeShortTransactions,int requestTransactionLimit){
        super(delegate);if(requestTransactionLimit<1)throw new IllegalArgumentException("Request transaction capacity must be positive");
        this.includeShortTransactions=includeShortTransactions;this.requestTransactionLimit=requestTransactionLimit;
    }
    Map<String,Object> snapshot(){return Map.of("slowQueries",List.copyOf(records),"omitted",omitted.get(),
        "requestTransactions",List.copyOf(requestTransactions),"omittedRequestTransactions",omittedRequestTransactions.get(),
        "admissionTransactions",List.copyOf(admissionTransactions),"omittedAdmissionTransactions",omittedAdmissionTransactions.get(),
        "slowConnectionAcquisitions",List.copyOf(connectionAcquisitions),"omittedConnectionAcquisitions",omittedConnectionAcquisitions.get(),
        "recentSlowQueries",List.copyOf(recentRecords));}
    /** Opt-in statistics from the isolated test PG only. Never return SQL text or bound values. */
    static List<Map<String,Object>> planningSnapshot(org.springframework.jdbc.core.JdbcTemplate jdbc){
        return jdbc.queryForList("""
            select queryid::text as query_id,toplevel,calls,plans,total_plan_time,total_exec_time,
                jit_functions,jit_generation_time,jit_inlining_time,jit_optimization_time,jit_emission_time,
                array_to_json(array(select distinct m[1] from regexp_matches(query,'(enterprise_ai_[a-z_]+)','g') m))::text as source_names
            from pg_stat_statements where dbid=(select oid from pg_database where datname=current_database())
                and query like '%enterprise_ai_%' and query not like '%pg_stat_statements%'
            order by total_plan_time+total_exec_time desc limit 256
            """);
    }
    @FunctionalInterface private interface ConnectionSource {Connection get() throws SQLException;}
    @Override public Connection getConnection() throws SQLException {return acquire(super::getConnection);}
    @Override public Connection getConnection(String username,String password) throws SQLException{return acquire(()->super.getConnection(username,password));}
    private Connection acquire(ConnectionSource source) throws SQLException {
        long started=System.nanoTime();Instant observedAt=Instant.now();var before=poolState();String outcome="ACQUIRED";
        try{return connection(source.get());}
        catch(SQLException failure){outcome=failure.getClass().getSimpleName();throw failure;}
        finally{
            long elapsed=java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-started);
            if(elapsed>=50){
                var value=new LinkedHashMap<String,Object>();value.put("startedAt",observedAt.toString());value.put("finishedAt",Instant.now().toString());
                value.put("durationMillis",elapsed);value.put("thread",Thread.currentThread().getName());value.put("callers",callers());
                value.put("outcome",outcome);value.put("poolBefore",before);value.put("poolAfter",poolState());
                if(connectionAcquisitions.size()<512)connectionAcquisitions.add(value);else omittedConnectionAcquisitions.incrementAndGet();
            }
        }
    }
    private Map<String,Integer> poolState(){
        if(getTargetDataSource() instanceof com.zaxxer.hikari.HikariDataSource pool && pool.getHikariPoolMXBean()!=null){
            var state=pool.getHikariPoolMXBean();return Map.of("active",state.getActiveConnections(),"idle",state.getIdleConnections(),
                "total",state.getTotalConnections(),"awaiting",state.getThreadsAwaitingConnection());
        }
        return Map.of();
    }
    private Connection connection(Connection original) throws SQLException {
        int backendPid=original.unwrap(org.postgresql.PGConnection.class).getBackendPID();
        var transaction=new AtomicReference<Transaction>();
        return (Connection)Proxy.newProxyInstance(Connection.class.getClassLoader(),new Class<?>[]{Connection.class},(proxy,method,args)->{
            Object result;
            long operationStarted=System.nanoTime(),operationCpuStarted=admissionProfile?cpuTime():0;
            try {result=invoke(original,method,args);}
            finally {
                if(Set.of("commit","rollback").contains(method.getName())){
                    var previous=transaction.getAndSet(null);
                    if(previous!=null){
                        long elapsed=java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-previous.started());
                        boolean finalAdmission=previous.callers().stream().anyMatch(caller->caller.contains("HistoricalNativeRequestAdmissionFixture.admit:"));
                        if(elapsed>=50||includeShortTransactions||finalAdmission){
                            var value=new LinkedHashMap<String,Object>();value.put("kind","TRANSACTION");
                            value.put("startedAt",previous.observedAt().toString());value.put("finishedAt",Instant.now().toString());
                            value.put("durationMillis",elapsed);value.put("thread",Thread.currentThread().getName());
                            value.put("postgresBackendPid",backendPid);
                            value.put("queryCount",previous.queryCount().get());
                            value.put("queryMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(previous.queryNanos().get()));
                            if(admissionProfile&&(finalAdmission||previous.callers().stream().anyMatch(caller->caller.contains("NativeRequestAdmissionStore.executionDeadline:")))){
                                value.put("threadCpuMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(cpuTime()-previous.cpuStarted()));
                                value.put("completionMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(System.nanoTime()-operationStarted));
                                value.put("completionThreadCpuMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(cpuTime()-operationCpuStarted));
                                value.put("queries",List.copyOf(previous.admissionQueries()));
                            }
                            value.put("callers",previous.callers());value.put("outcome",method.getName());
                            if(finalAdmission)synchronized(admissionTransactions){
                                if(admissionTransactions.size()<64)admissionTransactions.add(value);else omittedAdmissionTransactions.incrementAndGet();
                            }
                            // Background observations can fill the general log before a real Key expiry.
                            // Reserve a separate bounded sample for the request chain under measurement.
                            if(previous.callers().stream().anyMatch(caller->caller.contains("NativeRequestRegistrationStore.")
                                ||caller.contains("NativeRequestAdmissionStore.")||caller.contains("HistoricalNativeRequestRegistrationFixture.")||caller.contains("HistoricalNativeRequestAdmissionFixture."))){
                                if(requestTransactions.size()<requestTransactionLimit)requestTransactions.add(value);else omittedRequestTransactions.incrementAndGet();
                            }
                            record(value);
                        }
                    }
                }
            }
            if(method.getName().equals("setAutoCommit")&&args!=null&&Boolean.FALSE.equals(args[0]))
                transaction.set(new Transaction(System.nanoTime(),Instant.now(),callers(),new AtomicLong(),new AtomicLong(),
                    admissionProfile?cpuTime():0,new ArrayList<>()));
            if(result instanceof Statement statement){
                String sql=args!=null&&args.length>0&&args[0] instanceof String text?text:null;
                return statement(statement,sql,transaction,backendPid);
            }
            return result;
        });
    }
    private Statement statement(Statement original,String preparedSql,AtomicReference<Transaction> transaction,int backendPid){
        Class<?> type=original instanceof PreparedStatement?PreparedStatement.class:Statement.class;
        return (Statement)Proxy.newProxyInstance(type.getClassLoader(),new Class<?>[]{type},(proxy,method,args)->{
            if(!Set.of("execute","executeQuery","executeUpdate","executeLargeUpdate","executeBatch","executeLargeBatch").contains(method.getName()))
                return invoke(original,method,args);
            long started=System.nanoTime();Instant time=Instant.now();long cpuStarted=admissionProfile?cpuTime():0;
            try{return invoke(original,method,args);}finally{
                long nanos=System.nanoTime()-started;var current=transaction.get();
                if(current!=null){current.queryCount().incrementAndGet();current.queryNanos().addAndGet(nanos);}
                long elapsed=java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(nanos);
                boolean profile=current!=null&&admissionProfile&&current.callers().stream().anyMatch(caller->caller.contains("HistoricalNativeRequestAdmissionFixture.admit:")||caller.contains("NativeRequestAdmissionStore.executionDeadline:"));
                if(elapsed>=50||profile){
                    String sql=preparedSql!=null?preparedSql:args!=null&&args.length>0&&args[0] instanceof String text?text:"";
                    var value=new LinkedHashMap<String,Object>();value.put("kind","QUERY");value.put("startedAt",time.toString());value.put("finishedAt",Instant.now().toString());
                    value.put("durationMillis",elapsed);value.put("thread",Thread.currentThread().getName());
                    value.put("postgresBackendPid",backendPid);
                    value.put("sqlSha256",hash(sql.getBytes(java.nio.charset.StandardCharsets.UTF_8)));value.put("callers",callers());
                    var tables=new TreeSet<String>();var matcher=java.util.regex.Pattern.compile("\\benterprise_ai_[a-z_]+\\b").matcher(sql);
                    while(matcher.find())tables.add(matcher.group());value.put("sourceNames",tables);
                    if(profile&&current.admissionQueries().size()<256){
                        value.put("threadCpuMillis",java.util.concurrent.TimeUnit.NANOSECONDS.toMillis(cpuTime()-cpuStarted));
                        current.admissionQueries().add(value);
                    }
                    if(elapsed>=50)record(value);
                }
            }
        });
    }
    private void record(Map<String,Object> value){
        recentRecords.addLast(value);if(recentRecordCount.incrementAndGet()>512){recentRecords.pollFirst();recentRecordCount.decrementAndGet();}
        if(records.size()>=5000)omitted.incrementAndGet();else records.add(value);
    }
    private static long cpuTime(){return THREADS.isCurrentThreadCpuTimeSupported()?THREADS.getCurrentThreadCpuTime():0;}
    private List<String> callers(){return StackWalker.getInstance().walk(frames->frames
        .filter(f->f.getClassName().startsWith("org.dromara.web.enterprise.")&&!f.getClassName().equals(getClass().getName()))
        .limit(4).map(f->f.getClassName()+"."+f.getMethodName()+":"+f.getLineNumber()).toList());}
    private static Object invoke(Object target,Method method,Object[] args) throws Throwable {
        try{return method.invoke(target,args);}catch(InvocationTargetException failure){throw failure.getCause();}
    }
}
