package org.dromara.web.enterprise.gateway;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.ZoneId;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeLogContracts.*;

/** Summarizes already scoped complete candidates before business pagination. No extra I/O or historical remapping. */
final class NativeLogDeploymentSummary {
    private static final int MAX_DAY_ENTRIES=2000;
    private static final ZoneId SHANGHAI=ZoneId.of("Asia/Shanghai");
    private NativeLogDeploymentSummary() { }

    static DeploymentReference build(List<Row> rows) {
        var groups=new TreeMap<String,SortedMap<String,Sum>>();int entries=0,unassigned=0;
        for(var row:rows){
            if(row.deploymentId()==null){unassigned++;continue;}
            String day=shanghaiDate(row);
            var days=groups.computeIfAbsent(row.deploymentId(),ignored->new TreeMap<>());
            if(!days.containsKey(day)){
                if(++entries>MAX_DAY_ENTRIES)return new DeploymentReference("UNAVAILABLE","LOG_START_TIME_ASIA_SHANGHAI",null,List.of(),"NATIVE_LOG_DEPLOYMENT_CAPACITY");
                days.put(day,new Sum());
            }
            days.get(day).add(row);
        }
        var result=new ArrayList<DeploymentGroup>();
        groups.forEach((id,days)->{
            var total=new Sum();var daily=new ArrayList<LogDay>();
            days.forEach((date,sum)->{total.merge(sum);daily.add(new LogDay(date,sum.metrics()));});
            result.add(new DeploymentGroup(id,total.metrics(),List.copyOf(daily)));
        });
        return new DeploymentReference("OBSERVED","LOG_START_TIME_ASIA_SHANGHAI",Integer.toString(unassigned),List.copyOf(result),null);
    }

    static List<LogDay> organizationDays(List<Row> rows) {
        var days=new TreeMap<String,Sum>();
        for(var row:rows)days.computeIfAbsent(shanghaiDate(row),ignored->new Sum()).add(row);
        return days.entrySet().stream().map(day->new LogDay(day.getKey(),day.getValue().metrics())).toList();
    }

    private static String shanghaiDate(Row row) {
        return Instant.parse(row.startedAt()).atZone(SHANGHAI).toLocalDate().toString();
    }

    private static final class Sum {
        private long count,success,failure,unrecognized;
        private final BigDecimal[] values={BigDecimal.ZERO,BigDecimal.ZERO,BigDecimal.ZERO,BigDecimal.ZERO};
        private void add(Row row){
            count++;switch(row.status()){case "success"->success++;case "failure"->failure++;default->unrecognized++;}
            String[] fields={row.inputTokens(),row.outputTokens(),row.totalTokens(),row.rawAmount()};
            for(int i=0;i<values.length;i++)values[i]=values[i]==null || fields[i]==null?null:values[i].add(new BigDecimal(fields[i]));
        }
        private void merge(Sum other){
            count+=other.count;success+=other.success;failure+=other.failure;unrecognized+=other.unrecognized;
            for(int i=0;i<values.length;i++)values[i]=values[i]==null || other.values[i]==null?null:values[i].add(other.values[i]);
        }
        private LogMetrics metrics(){return new LogMetrics(Long.toString(count),Long.toString(success),Long.toString(failure),Long.toString(unrecognized),
            text(0),text(1),text(2),text(3));}
        private String text(int index){return values[index]==null?null:values[index].stripTrailingZeros().toPlainString();}
    }
}
