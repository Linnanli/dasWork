package org.dromara.web.enterprise.deployment;

import cn.hutool.extra.spring.SpringUtil;
import org.dromara.web.enterprise.EnterpriseStore;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.credential.*;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.*;
import tools.jackson.databind.json.JsonMapper;
import java.io.ByteArrayInputStream;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.security.cert.*;
import java.security.spec.X509EncodedKeySpec;
import java.util.*;

/** Test-only child JVM runs the production host loader against actual PG, sealed files and Docker. No runtime qualifier is installed. */
public final class DeploymentHostExecutorFixture {
    public record Configuration(String jdbcUrl,String databasePassword,String root,String docker,String network,
        String artifacts,String vault,String artifactPublicKey,String nodePublicKey,String proxyPublicKey,String certificate,
        String leaseId,long fence,String releaseId,ServingSetService.Target target,String result) { }
    private DeploymentHostExecutorFixture(){ }
    public static void main(String[] arguments) throws Exception {
        var mapper=JsonMapper.builder().build();var beans=new DefaultListableBeanFactory();beans.registerSingleton("jsonMapper",mapper);
        new SpringUtil().postProcessBeanFactory(beans);var json=new AiJson(mapper);
        Path file=Path.of(arguments[0]);
        if(Files.isSymbolicLink(file) || !Files.isRegularFile(file)
            || !Files.getPosixFilePermissions(file).equals(PosixFilePermissions.fromString("rw-------")))throw new IllegalArgumentException("Isolated fixture configuration unavailable");
        var config=json.read(Files.readString(file),Configuration.class);
        var source=new DriverManagerDataSource(config.jdbcUrl(),"physical_test",config.databasePassword());
        var store=new EnterpriseStore(new JdbcTemplate(source),new DataSourceTransactionManager(source),
            new CommandDigest(mapper,"outer","outer:"+Base64.getEncoder().encodeToString(new byte[32])));
        var metadata=new CredentialMetadataRepository(store.jdbc(),json);var leases=new DeploymentLeaseService(store,json);
        var resources=new ResourceReferenceService(store,leases,metadata);var identities=new DeploymentServiceIdentity(store);
        // Read-only artifact trust: the executor child never receives an artifact signing key.
        var artifacts=new SignedArtifactStore(Path.of(config.artifacts()),json,null,null,Map.of("release",publicKey(config.artifactPublicKey())),Set.of("https://provider.test"));
        var packages=new DeploymentPackageService(store,json,leases,resources,metadata,artifacts,Set.of("https://provider.test"));
        var verifier=new DeploymentEvidenceVerifier(json,Map.of("node",publicKey(config.nodePublicKey())),Map.of("proxy",publicKey(config.proxyPublicKey())));
        var authority=new DeploymentLoadAuthority(store,json,identities,leases,packages,metadata,resources);
        var certificate=(X509Certificate)CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(Base64.getDecoder().decode(config.certificate())));
        var grant=authority.authorize(identities.authenticate(certificate),config.leaseId(),config.fence(),config.releaseId(),config.target());
        var vault=new EncryptedVolumeSecretStore(mapper,config.vault(),"enc","enc:"+material(1),"fp","fp:"+material(2));
        var loader=new DockerPackageLoader(Path.of(config.root()),Path.of(config.docker()),
            "ghcr.io/berriai/litellm@sha256:3d88bd757134a00e8c00237b85a021ab1f6d54abb9c1df750f411dbe7256a500",config.network(),json,artifacts,verifier,vault);
        var result=loader.load(grant);
        Files.writeString(Path.of(config.result()),json.write(result),StandardOpenOption.CREATE_NEW);
        Files.setPosixFilePermissions(Path.of(config.result()),PosixFilePermissions.fromString("rw-------"));
    }
    private static PublicKey publicKey(String value) throws Exception {
        return KeyFactory.getInstance("Ed25519").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(value)));
    }
    private static String material(int value){byte[] bytes=new byte[32];Arrays.fill(bytes,(byte)value);return Base64.getEncoder().encodeToString(bytes);}
}
