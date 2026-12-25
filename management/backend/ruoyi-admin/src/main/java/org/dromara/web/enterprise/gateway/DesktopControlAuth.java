package org.dromara.web.enterprise.gateway;

import io.grpc.*;
import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseSessions;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

@Component
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled","spring.grpc.server.enabled"},havingValue="true")
final class DesktopControlAuth implements ServerInterceptor {
    static final Context.Key<EnterpriseSessions.DesktopOrigin> ORIGIN=Context.key("desktop-origin");
    private static final Metadata.Key<String> AUTH=Metadata.Key.of("authorization",Metadata.ASCII_STRING_MARSHALLER);
    private final EnterpriseSessions sessions;

    DesktopControlAuth(EnterpriseSessions sessions) { this.sessions=sessions; }

    @Override
    public <I,O> ServerCall.Listener<I> interceptCall(ServerCall<I,O> call, Metadata headers, ServerCallHandler<I,O> next) {
        Status error=Status.UNAUTHENTICATED;
        String value=headers.get(AUTH);
        if (value!=null && value.startsWith("Bearer ")) {
            EnterpriseSessions.DesktopOrigin origin;
            try {
                origin=sessions.authenticateDesktopChannel(value.substring(7));
            } catch (EnterpriseException failure) {
                if (failure.status()>=500) error=Status.UNAVAILABLE;
                origin=null;
            } catch (RuntimeException failure) {
                error=Status.UNAVAILABLE;
                origin=null;
            }
            if (origin!=null)
                return Contexts.interceptCall(Context.current().withValue(ORIGIN,origin),call,headers,next);
        }
        call.close(error,new Metadata());
        return new ServerCall.Listener<>() {};
    }
}
