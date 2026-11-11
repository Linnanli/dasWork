package org.dromara.web.enterprise.transport;

import jakarta.servlet.http.HttpServletRequest;
import org.dromara.web.enterprise.EnterpriseException;
import org.eclipse.jetty.server.*;
import org.eclipse.jetty.util.ssl.SslContextFactory;
import java.io.InputStream;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermission;
import java.security.KeyStore;
import java.security.cert.X509Certificate;
import java.util.*;

/** Connector ownership and TLS peer evidence taken directly from Jetty. */
public abstract class ServiceTlsTransport {
    private static final String ATTRIBUTE=ServiceTlsTransport.class.getName()+".physicalPeer";
    private final SslContextFactory.Server ssl;
    private final String name,host;
    private final int port;
    private final boolean mutual;
    private ServerConnector connector;
    private static final class Peer {
        final ServiceTlsTransport owner;final X509Certificate certificate;
        private Peer(ServiceTlsTransport owner,X509Certificate certificate) {this.owner=owner;this.certificate=certificate;}
    }
    protected ServiceTlsTransport(String name,String errorCode,String host,int port,String keyStore,String keyPassword,String trustStore,String trustPassword) {
        this(name,errorCode,host,port,keyStore,keyPassword,trustStore,trustPassword,true);
    }
    protected ServiceTlsTransport(String name,String errorCode,String host,int port,String keyStore,String keyPassword) {
        this(name,errorCode,host,port,keyStore,keyPassword,null,null,false);
    }
    private ServiceTlsTransport(String name,String errorCode,String host,int port,String keyStore,String keyPassword,
                                String trustStore,String trustPassword,boolean mutual) {
        try {
            if(host==null || host.isBlank() || port<0 || port>65535 || keyPassword==null || keyPassword.isEmpty()) throw new IllegalArgumentException();
            this.name=name;this.host=host;this.port=port;this.mutual=mutual;ssl=new SslContextFactory.Server();
            KeyStore server=load(keyStore,keyPassword);
            var aliases=Collections.list(server.aliases());if(aliases.size()!=1 || !server.isKeyEntry(aliases.getFirst())) throw new IllegalArgumentException();
            X509Certificate leaf=(X509Certificate)server.getCertificate(aliases.getFirst());leaf.checkValidity();
            if(leaf.getBasicConstraints()>=0 || leaf.getExtendedKeyUsage()==null || !leaf.getExtendedKeyUsage().contains("1.3.6.1.5.5.7.3.1")) throw new IllegalArgumentException();
            ssl.setKeyStore(server);ssl.setKeyManagerPassword(keyPassword);
            if(mutual) {
                if(trustPassword==null || trustPassword.isEmpty()) throw new IllegalArgumentException();
                KeyStore trust=load(trustStore,trustPassword);
                var authorities=Collections.list(trust.aliases());if(authorities.isEmpty()) throw new IllegalArgumentException();
                for(String alias:authorities) {if(!trust.isCertificateEntry(alias)) throw new IllegalArgumentException();X509Certificate ca=(X509Certificate)trust.getCertificate(alias);ca.checkValidity();if(ca.getBasicConstraints()<0) throw new IllegalArgumentException();}
                ssl.setTrustStore(trust);ssl.setNeedClientAuth(true);
            }
            ssl.setIncludeProtocols("TLSv1.3","TLSv1.2");ssl.setRenegotiationAllowed(false);
        }catch(Exception failure){throw new EnterpriseException(errorCode,503,"专用 TLS 密钥或信任配置尚不可用");}
    }
    public final synchronized void install(Server server) {
        if(connector!=null) throw new IllegalStateException("Dedicated service connector already installed");
        var http=new HttpConfiguration();http.setSendServerVersion(false);http.setRequestHeaderSize(16384);http.addCustomizer(new SecureRequestCustomizer());
        http.addCustomizer((request,headers)-> {
            if(request.getConnectionMetaData().getConnector()!=connector) throw new IllegalStateException("Unexpected service connector");
            var session=request.getConnectionMetaData().getConnection().getEndPoint().getSslSessionData();
            if(session==null) throw new IllegalStateException("TLS session unavailable");
            var certificates=session.peerCertificates();
            if(mutual && (certificates==null || certificates.length==0)) throw new IllegalStateException("TLS peer certificate unavailable");
            request.setAttribute(ATTRIBUTE,new Peer(this,mutual ? certificates[0] : null));return request;
        });
        connector=new ServerConnector(server,new SslConnectionFactory(ssl,"http/1.1"),new HttpConnectionFactory(http));
        connector.setName(name);connector.setHost(host);connector.setPort(port);connector.setIdleTimeout(30000);server.addConnector(connector);
    }
    public final boolean owns(HttpServletRequest request) {return request.getAttribute(ATTRIBUTE) instanceof Peer peer && peer.owner==this;}
    public final X509Certificate certificate(HttpServletRequest request) {
        if(request.getAttribute(ATTRIBUTE) instanceof Peer peer && peer.owner==this && peer.certificate!=null) return peer.certificate;
        throw new EnterpriseException("SERVICE_CHANNEL_REQUIRED",403,"内部接口仅接受对应的专用双向 TLS 服务连接");
    }
    public final int localPort() {if(connector==null || connector.getLocalPort()<1) throw new IllegalStateException("Service connector not running");return connector.getLocalPort();}
    private static KeyStore load(String configured,String password) throws Exception {
        Path path=Path.of(configured);if(!path.isAbsolute() || !path.normalize().equals(path) || !path.toRealPath().equals(path) || Files.isSymbolicLink(path)
            || !Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path).equals(Set.of(PosixFilePermission.OWNER_READ,PosixFilePermission.OWNER_WRITE))) throw new IllegalArgumentException();
        KeyStore result=KeyStore.getInstance("PKCS12");try(InputStream stream=Files.newInputStream(path,LinkOption.NOFOLLOW_LINKS)){result.load(stream,password.toCharArray());}return result;
    }
}
