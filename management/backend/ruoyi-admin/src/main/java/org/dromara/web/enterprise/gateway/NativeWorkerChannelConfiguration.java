package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.*;
import javax.net.ssl.*;
import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.ByteBuffer;
import java.nio.file.*;
import java.security.KeyStore;
import java.util.*;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Optional deployment-owned channel file. No endpoint is discovered or enrolled from a browser. */
@Configuration(proxyBeanMethods=false)
@ConditionalOnProperty(name={"enterprise.enabled","enterprise.ai.native-management.enabled"},havingValue="true")
public class NativeWorkerChannelConfiguration {
    @Bean(destroyMethod="close") NativeWorkerChannelService nativeWorkerChannels(
        NativeHostPidMapService maps,NativeFleetTrust fleet,AiJson json,
        @Value("${enterprise.ai.native-management.worker-channels-path:}") String file,
        @Value("${enterprise.ai.native-management.worker-channels-sha256:}") String pin,
        @Value("${enterprise.ai.native-management.admin-trust-store:}") String trustStore,
        @Value("${enterprise.ai.native-management.admin-trust-store-password:}") String trustPassword,
        @Value("${enterprise.ai.native-management.admin-master-key:}") String master) {
        if(file.isEmpty() && pin.isEmpty())
            return new NativeWorkerChannelService(maps::observeCurrentMaps,null,List.of());
        char[] password=trustPassword.toCharArray(),secret=master.toCharArray();
        var channels=new ArrayList<NativeWorkerChannelService.Channel>();
        try {
            require(fleet.configured());
            byte[] raw=pinned(file,pin);
            var hosts=fleet.manifest().hosts().stream().map(NativeFleetContracts.Host::hostId).collect(java.util.stream.Collectors.toSet());
            var images=fleet.manifest().hosts().stream().flatMap(h->h.services().stream()).map(NativeFleetContracts.Service::imageDigest)
                .collect(java.util.stream.Collectors.toSet());
            var document=NativeWorkerChannelService.parse(raw,json,fleet.manifestHash(),hosts,images);
            var keys=KeyStore.getInstance("PKCS12");
            try(var input=Files.newInputStream(Path.of(trustStore))){keys.load(input,password);}
            var managers=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());managers.init(keys);
            var tls=SSLContext.getInstance("TLS");tls.init(null,managers.getTrustManagers(),null);
            for(var spec:document.channels()) {
                var transport=new LiteLlmAdminAdapter(URI.create(spec.origin()),tls,spec.certificateSha256(),secret,json);
                channels.add(new NativeWorkerChannelService.Channel(spec,
                    NativeWorkerChannelService.probe(new NativeProcessApiAdapter(transport),transport,
                        new NativeV1AdminAdapter(transport,json,java.time.Clock.systemUTC()))));
            }
            return new NativeWorkerChannelService(maps::observeCurrentMaps,document,channels);
        }catch(Exception failure){
            for(var channel:channels)channel.probe().close();
            throw new IllegalStateException("Native worker channel configuration unavailable");
        }finally{Arrays.fill(password,'\0');Arrays.fill(secret,'\0');}
    }

    private static byte[] pinned(String file,String pin) throws Exception {
        match(pin,HEX);Path path=Path.of(file);
        require(path.isAbsolute() && Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS));
        try(var input=Files.newByteChannel(path,Set.of(StandardOpenOption.READ,LinkOption.NOFOLLOW_LINKS));
            var output=new ByteArrayOutputStream()) {
            var buffer=ByteBuffer.allocate(8192);
            while(input.read(buffer)>=0){
                require(output.size()+buffer.position()<=1_048_576);
                output.write(buffer.array(),0,buffer.position());buffer.clear();
            }
            byte[] raw=output.toByteArray();require(hash(raw).equals(pin));return raw;
        }
    }
}
