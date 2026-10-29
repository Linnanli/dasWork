package org.dromara.web.enterprise.deployment;

import javax.net.ssl.*;
import java.io.*;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.*;
import java.security.cert.X509Certificate;
import java.time.Duration;
import java.util.*;

/** Real short-lived CA/server/client certificates. No permissive trust manager or hostname bypass is installed. */
public final class DeploymentTestTls implements AutoCloseable {
    public final Path root,server,trust;
    public final String password=UUID.randomUUID().toString();
    final Map<String,Path> clients=new HashMap<>();
    public DeploymentTestTls() {
        try {
            root=Files.createTempDirectory(Path.of("target").toAbsolutePath(),"deployment-tls-").toRealPath();Files.setPosixFilePermissions(root,PosixFilePermissions.fromString("rwx------"));
            command("openssl","req","-x509","-newkey","rsa:2048","-nodes","-keyout","ca.key","-out","ca.crt","-subj","/CN=T08 Test CA","-days","2",
                "-addext","basicConstraints=critical,CA:TRUE","-addext","keyUsage=critical,keyCertSign,cRLSign");
            server=certificate("server","serverAuth",false);clients.put("worker",certificate("worker","clientAuth",false));clients.put("diagnostic",certificate("diagnostic","clientAuth",false));
            clients.put("outsider",certificate("outsider","clientAuth",false));clients.put("expired",certificate("expired","clientAuth",true));
            trust=root.resolve("trust.p12");command(Path.of(System.getProperty("java.home"),"bin","keytool").toString(),"-importcert","-noprompt","-alias","ca","-file","ca.crt","-keystore",trust.toString(),"-storetype","PKCS12","-storepass",password);
            try(var files=Files.list(root)){for(Path file:files.toList())Files.setPosixFilePermissions(file,PosixFilePermissions.fromString("rw-------"));}
        }catch(Exception failure){throw new IllegalStateException("Cannot create isolated TLS test certificates",failure);}
    }
    private Path certificate(String name,String usage,boolean expired) throws Exception {
        command("openssl","req","-newkey","rsa:2048","-nodes","-keyout",name+".key","-out",name+".csr","-subj","/CN=enterprise.admin");
        Path extensions=root.resolve(name+".ext");Files.writeString(extensions,"basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature,keyEncipherment\nextendedKeyUsage="+usage+"\n"+(name.equals("server")?"subjectAltName=DNS:localhost,IP:127.0.0.1\n":""));
        command("openssl","x509","-req","-in",name+".csr","-CA","ca.crt","-CAkey","ca.key","-CAcreateserial","-out",name+".crt","-days",expired?"0":"1","-extfile",extensions.toString());
        Path path=root.resolve(name+".p12");command("openssl","pkcs12","-export","-name","service","-inkey",name+".key","-in",name+".crt","-certfile","ca.crt","-out",path.toString(),"-passout","pass:"+password);return path;
    }
    public HttpClient client(String identity) throws Exception {
        KeyManager[] managers=null;if(identity!=null) {KeyStore keyStore=store(clients.get(identity));var factory=KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());factory.init(keyStore,password.toCharArray());managers=factory.getKeyManagers();}
        var trustFactory=TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());trustFactory.init(store(trust));var ssl=SSLContext.getInstance("TLS");ssl.init(managers,trustFactory.getTrustManagers(),new SecureRandom());
        return HttpClient.newBuilder().sslContext(ssl).connectTimeout(Duration.ofSeconds(5)).version(HttpClient.Version.HTTP_1_1).build();
    }
    public X509Certificate certificate(String identity) throws Exception {return (X509Certificate)store(clients.get(identity)).getCertificate("service");}
    private KeyStore store(Path path) throws Exception {var result=KeyStore.getInstance("PKCS12");try(InputStream input=Files.newInputStream(path)){result.load(input,password.toCharArray());}return result;}
    private void command(String... args) throws Exception {
        var process=new ProcessBuilder(args).directory(root.toFile()).redirectErrorStream(true).start();
        var captured=new ByteArrayOutputStream(8192);byte[] buffer=new byte[4096];
        try(var stream=process.getInputStream()){
            for(int read;(read=stream.read(buffer))!=-1;)if(captured.size()<8192)captured.write(buffer,0,Math.min(read,8192-captured.size()));
        }
        int exit=process.waitFor();
        if(exit!=0){
            String stage=Path.of(args[0]).getFileName().toString().equals("keytool")?"keytool":switch(args[1]){case "req"->"req";case "x509"->"x509";case "pkcs12"->"pkcs12";default->"unknown";};
            String output=captured.toString(StandardCharsets.UTF_8).replace(password,"[REDACTED]").replace(root.toString(),"[TLS_TEST_DIR]");
            if(output.contains("-----BEGIN")||output.contains("-----END"))output="[PEM output omitted]";
            var diagnostic=Files.createTempFile(root,"command-failure-",".txt",PosixFilePermissions.asFileAttribute(PosixFilePermissions.fromString("rw-------")));
            Files.writeString(diagnostic,"stage="+stage+"\nexitCode="+exit+"\n"+output,StandardCharsets.UTF_8);
            throw new IllegalStateException("TLS test certificate command failed; diagnostic="+diagnostic.getFileName());
        }
    }
    @Override public void close() throws IOException {try(var files=Files.walk(root)){for(Path path:files.sorted(Comparator.reverseOrder()).toList())Files.delete(path);}}
}
