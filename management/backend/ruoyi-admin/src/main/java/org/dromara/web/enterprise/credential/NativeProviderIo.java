package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseStore;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import java.sql.*;

/** Provider-scoped native I/O fence. Concurrent overwrites remain allowed; checks cannot overlap them. */
@Component
@ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public class NativeProviderIo {
    public interface Guard extends AutoCloseable { @Override void close(); }
    private final EnterpriseStore store;
    public NativeProviderIo(EnterpriseStore store){this.store=store;}
    /** Shared among overwrites; rejects a concurrent endpoint check without waiting or freezing edit versions. */
    public Guard writing(long provider){return acquire(provider,true);}
    /** Exclusive for this provider only, until the bounded native probe and result commit finish. */
    public Guard checking(long provider){return acquire(provider,false);}
    private Guard acquire(long provider,boolean shared){
        String name="daswork-native-provider:"+provider;
        Connection connection=null;
        try{
            connection=store.jdbc().getDataSource().getConnection();
            if(!lock(connection,name,shared,true)){
                connection.close();connection=null;
                throw new EnterpriseException("NATIVE_PROVIDER_IO_BUSY",409,"供应商凭据修改或基础检查正在进行，请稍后再试");
            }
            Connection held=connection;
            return ()->{
                try{
                    if(!lock(held,name,shared,false))throw new SQLException("provider fence lost");
                }catch(SQLException failure){
                    try{held.abort(Runnable::run);}catch(SQLException ignored){ /* close below also discards a closed connection */ }
                    throw unavailable();
                }finally{
                    try{held.close();}catch(SQLException failure){throw unavailable();}
                }
            };
        }catch(SQLException failure){
            if(connection!=null)try{connection.close();}catch(SQLException ignored){ }
            throw unavailable();
        }
    }
    private static boolean lock(Connection connection,String name,boolean shared,boolean acquire) throws SQLException {
        String function=acquire?"pg_try_advisory_lock":"pg_advisory_unlock";
        try(var statement=connection.prepareStatement("select "+function+(shared?"_shared":"")+"(hashtextextended(?,6072026))")){
            statement.setString(1,name);
            try(var result=statement.executeQuery()){return result.next() && result.getBoolean(1);}
        }
    }
    private static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_PROVIDER_IO_UNAVAILABLE",503,"供应商原生操作并发状态无法核对");}
}
