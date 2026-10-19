package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.*;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static org.junit.jupiter.api.Assertions.*;

/** Real filesystem/cryptography tests, including a killed JVM and two concurrent adapter instances. */
@Tag("dev")
class EncryptedVolumeSecretStoreTest {
    @TempDir Path temporary;
    static final JsonMapper JSON=JsonMapper.builder().build();
    static final String AES=key(1), AES2=key(2), FP=key(3), FP2=key(4);
    static final String SECRET="  provider-secret-真实值-0123456789  ";

    @Test void fixedVersionsPreserveExactValuesAndKeepWithoutReturningMaterial() throws Exception {
        var store=store("vault"); String id=UUID.randomUUID().toString();
        var request=request(id,1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET),new Field("tenant",Action.REPLACE,"tenant-secret")));
        var staged=store.stage(request); assertTrue(store.confirm(staged.secretRef(),20,1));
        assertEquals(List.of("apiKey","tenant"),staged.fieldNames());
        assertEquals(Map.of("apiKey",SECRET,"tenant","tenant-secret"),values(staged,"vault",AES));
        var second=store.stage(request(UUID.randomUUID().toString(),2,new Base(staged.secretRef(),1),
            List.of(new Field("apiKey",Action.REPLACE,""),new Field("tenant",Action.REPLACE,"another-tenant"))));
        assertEquals(Map.of("apiKey",SECRET,"tenant","another-tenant"),values(second,"vault",AES));
        assertEquals(SECRET,values(staged,"vault",AES).get("apiKey"));
        assertEquals(staged,store.stage(request));
        assertFalse(staged.toString().contains(SECRET)); assertFalse(request.toString().contains(SECRET));
        try (var paths=Files.list(root("vault"))) {
            for (Path path:paths.toList()) {
                assertEquals(PosixFilePermissions.fromString("rw-------"),Files.getPosixFilePermissions(path));
                assertFalse(new String(Files.readAllBytes(path),StandardCharsets.UTF_8).contains(SECRET));
                assertFalse(new String(Files.readAllBytes(path),StandardCharsets.UTF_8).contains(FP));
            }
        }
        assertEquals(PosixFilePermissions.fromString("rwx------"),Files.getPosixFilePermissions(root("vault")));
    }

    @Test void originalFingerprintAndEncryptionHistorySurviveIndependentRotations() throws Exception {
        var initial=store("vault"); var request=request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET)));
        var original=initial.stage(request);
        var fingerprintOnly=ring("vault","a","a:"+AES,"f2","f:"+FP+",f2:"+FP2);
        assertEquals(original,fingerprintOnly.prepare(request)); assertEquals(original,fingerprintOnly.stage(request));
        var encryptionOnly=ring("vault","a2","a:"+AES+",a2:"+AES2,"f","f:"+FP);
        assertEquals(original,encryptionOnly.stage(request)); assertTrue(encryptionOnly.confirm(original.secretRef(),20,1));
        var both=ring("vault","a2","a:"+AES+",a2:"+AES2,"f2","f:"+FP+",f2:"+FP2);
        assertEquals(original,both.stage(request));
        var fresh=both.stage(request(UUID.randomUUID().toString(),2,new Base(original.secretRef(),1),List.of(new Field("apiKey",Action.REPLACE,"replacement"))));
        assertEquals("f2",fresh.fingerprint().keyId()); assertEquals("a2",encryptionId(fresh,"vault"));
        assertEquals(SECRET,values(original,"vault",AES).get("apiKey"));
        var readOnly=ring("vault","","a:"+AES+",a2:"+AES2,"","f:"+FP+",f2:"+FP2);
        assertFalse(readOnly.ready()); assertEquals(original,readOnly.stage(request)); assertTrue(readOnly.confirm(fresh.secretRef(),20,2));
    }

    @Test void missingHistoricalKeysConflictAndMalformedInputsHaveNoNewSnapshotSideEffects() throws Exception {
        var store=store("vault"); String command=UUID.randomUUID().toString();
        var request=request(command,1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))); var original=store.stage(request);
        byte[] before=Files.readAllBytes(root("vault").resolve(original.secretRef()+".secret"));
        var noFingerprint=ring("vault","a","a:"+AES,"f2","f2:"+FP2);
        assertError("COMMAND_VERIFICATION_UNAVAILABLE",()->noFingerprint.stage(request));
        assertError("COMMAND_CONFLICT",()->store.stage(request(command,999,null,List.of(new Field("apiKey",Action.REPLACE,"different")))));
        assertError("SECRET_STORE_UNAVAILABLE",()->ring("vault","a2","a2:"+AES2,"f","f:"+FP).stage(request));
        assertArrayEquals(before,Files.readAllBytes(root("vault").resolve(original.secretRef()+".secret")));
        for (String value:List.of("******","[REDACTED]","凭据版本1已配置","bad\nvalue"," ","\uD800"))
            assertError("VALIDATION_ERROR",()->store.stage(request(UUID.randomUUID().toString(),2,null,List.of(new Field("apiKey",Action.REPLACE,value)))));
        assertError("VALIDATION_ERROR",()->store.stage(request(UUID.randomUUID().toString(),2,null,List.of(new Field("apiKey",Action.KEEP,"oops")))));
        assertError("VALIDATION_ERROR",()->store.stage(request(UUID.randomUUID().toString(),2,null,List.of(new Field("apiKey",Action.REPLACE,"")))));
        assertEquals(1,store.inventory(null,100).records().size());
        assertEquals(original,ring("vault","a","a:"+AES,"f","f:"+FP).stage(request));
    }

    @Test void concurrentSeparateAdaptersResolveOneImmutableSnapshotAndRejectActorMismatch() throws Exception {
        var first=store("vault"); var second=store("vault"); String command=UUID.randomUUID().toString();
        try (var executor=Executors.newFixedThreadPool(8)) {
            var futures=new ArrayList<Future<Metadata>>();
            for (int i=0;i<16;i++) { final int candidate=i+1;
                futures.add(executor.submit(()->(candidate%2==0?first:second).stage(request(command,candidate,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))))));
            }
            var original=futures.getFirst().get(10,TimeUnit.SECONDS);
            for (var future:futures) assertEquals(original,future.get(10,TimeUnit.SECONDS));
            assertEquals(1,first.inventory(null,100).records().size());
        }
        assertError("COMMAND_CONFLICT",()->second.stage(new Request(1,8,command,20,null,1,Mutation.REPLACE,List.of(new Field("apiKey",Action.REPLACE,SECRET)))));
    }

    @Test void onlyClaimRecoveryUsesOriginalInnerKeyAndVersionBeforeAnySnapshotSideEffect() throws Exception {
        var request=request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET)));
        Metadata original=store("vault").prepare(request); var claim=new UnboundClaim(original);
        assertEquals(0,store("vault").inventory(null,100).records().size());
        var lostHistory=ring("vault","a","a:"+AES,"f2","f2:"+FP2);
        assertError("COMMAND_VERIFICATION_UNAVAILABLE",()->lostHistory.stageClaimed(request,claim));
        assertEquals(0,store("vault").inventory(null,100).records().size());
        var rotated=ring("vault","a2","a:"+AES+",a2:"+AES2,"f2","f:"+FP+",f2:"+FP2);
        var retry=request(request.commandId(),999,null,List.of(new Field("apiKey",Action.REPLACE,SECRET)));
        assertEquals(original,rotated.prepareClaimed(retry,claim));assertEquals(original,rotated.stageClaimed(retry,claim));
        assertEquals(original,rotated.stage(retry)); assertEquals("f",original.fingerprint().keyId());assertTrue(rotated.confirm(original.secretRef(),20,1));
        assertError("COMMAND_CONFLICT",()->rotated.stageClaimed(request(request.commandId(),999,null,List.of(new Field("apiKey",Action.REPLACE,"different"))),claim));
        assertEquals(1,rotated.inventory(null,100).records().size());
    }

    @Test void acceptedHistoryVerificationNeedsNoVolumeOrEncryptionKeyAndNeverStagesNewMaterial() throws Exception {
        var request=request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET)));
        Metadata original=store("vault").stage(request);
        var historicalVerifier=ring("offline-volume","a2","a2:"+AES2,"f2","f:"+FP+",f2:"+FP2);
        historicalVerifier.verifyClaim(request,original);assertFalse(Files.exists(root("offline-volume")));
        assertError("COMMAND_VERIFICATION_UNAVAILABLE",()->ring("offline-volume","a2","a2:"+AES2,"f2","f2:"+FP2).verifyClaim(request,original));
        assertFalse(Files.exists(root("offline-volume")));
        Metadata destroyed=store("vault").destroy(new DestroyPermit(original.secretRef(),20,1,UUID.randomUUID().toString()));
        historicalVerifier.verifyClaim(request,destroyed);assertFalse(Files.exists(root("offline-volume")));
    }

    @Test void fieldDeletionRetainsOtherValuesAndDestroyLostAcknowledgementNeverRecreatesSecret() throws Exception {
        var store=store("vault"); var request=request(UUID.randomUUID().toString(),1,null,
            List.of(new Field("apiKey",Action.REPLACE,SECRET),new Field("tenant",Action.REPLACE,"tenant-secret")));
        var original=store.stage(request);
        var deletion=new Request(1,7,UUID.randomUUID().toString(),20,new Base(original.secretRef(),1),2,Mutation.DELETE_FIELDS,List.of(new Field("apiKey",Action.DELETE,null)));
        var partial=store.stage(deletion); assertEquals(Map.of("tenant","tenant-secret"),values(partial,"vault",AES));
        assertEquals(SECRET,values(original,"vault",AES).get("apiKey"));
        var permit=new DestroyPermit(original.secretRef(),20,1,UUID.randomUUID().toString());
        var destroyed=store.destroy(permit); assertEquals(State.DESTROYED,destroyed.state());
        assertEquals(destroyed,store.inspect(original.secretRef()));
        assertFalse(store.confirm(original.secretRef(),20,1)); assertEquals(Map.of(),values(destroyed,"vault",AES));
        var restarted=store("vault"); assertEquals(destroyed,restarted.destroy(permit)); assertEquals(destroyed,restarted.stage(request));
        assertError("CREDENTIAL_VERSION_UNAVAILABLE",()->restarted.stage(request(UUID.randomUUID().toString(),3,new Base(original.secretRef(),1),List.of(new Field("apiKey",Action.REPLACE,"new")))));
        assertTrue(restarted.confirm(partial.secretRef(),20,2));
        assertError("CREDENTIAL_REFERENCE_MISMATCH",()->restarted.destroy(new DestroyPermit(partial.secretRef(),99,2,UUID.randomUUID().toString())));
        assertError("CREDENTIAL_REFERENCE_MISMATCH",()->restarted.confirm(partial.secretRef(),20,999));
    }

    @Test void authenticatedBackupsRestoreFixedVersionsAndCannotResurrectPgOrLocalTombstones() throws Exception {
        var store=store("vault"); var first=store.stage(request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))));
        var second=store.stage(request(UUID.randomUUID().toString(),2,new Base(first.secretRef(),1),List.of(new Field("apiKey",Action.REPLACE,"second"))));
        Path backup=root("backup.sealed"); String id=store.backup(backup);
        byte[] backupBytes=Files.readAllBytes(backup); assertError("SECRET_STORE_UNAVAILABLE",()->store.backup(backup));
        assertArrayEquals(backupBytes,Files.readAllBytes(backup));
        assertFalse(new String(Files.readAllBytes(backup),StandardCharsets.UTF_8).contains(SECRET));
        var restored=store("restored"); restored.restore(backup,new RestoreAuthority(id,Set.of(first.secretRef())));
        assertFalse(restored.confirm(first.secretRef(),20,1)); assertTrue(restored.confirm(second.secretRef(),20,2));
        assertEquals("second",values(second,"restored",AES).get("apiKey"));
        var destroyed=store.destroy(new DestroyPermit(second.secretRef(),20,2,UUID.randomUUID().toString()));
        store.restore(backup,new RestoreAuthority(id,Set.of())); assertEquals(destroyed,store.inventory(null,100).records().stream()
            .filter(record->record.secretRef().equals(second.secretRef())).findFirst().orElseThrow());
        assertFalse(store.confirm(second.secretRef(),20,2)); assertTrue(store.confirm(first.secretRef(),20,1));
        assertError("SECRET_STORE_UNAVAILABLE",()->store("wrong-id").restore(backup,new RestoreAuthority(UUID.randomUUID().toString(),Set.of())));
        assertEquals(0,store("wrong-id").inventory(null,100).records().size());
        var foreign=store("foreign"); assertTrue(foreign.ready());
        assertError("SECRET_STORE_UNAVAILABLE",()->foreign.restore(backup,new RestoreAuthority(id,Set.of())));
    }

    @Test void restoreAlsoAppliesPgTombstonesToLocalRecordsCreatedAfterBackup() throws Exception {
        var store=store("vault"); var first=store.stage(request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))));
        Path backup=root("backup.sealed"); String id=store.backup(backup);
        var later=store.stage(request(UUID.randomUUID().toString(),2,null,List.of(new Field("apiKey",Action.REPLACE,"later"))));
        store.restore(backup,new RestoreAuthority(id,Set.of(later.secretRef())));
        assertTrue(store.confirm(first.secretRef(),20,1)); assertFalse(store.confirm(later.secretRef(),20,2));
    }

    @Test void tamperedCiphertextSwappedFilesAndTamperedBackupFailAuthentication() throws Exception {
        var store=store("vault"); var first=store.stage(request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))));
        var second=store.stage(request(UUID.randomUUID().toString(),2,null,List.of(new Field("apiKey",Action.REPLACE,"second"))));
        Path firstPath=root("vault").resolve(first.secretRef()+".secret"), secondPath=root("vault").resolve(second.secretRef()+".secret");
        byte[] original=Files.readAllBytes(firstPath); Files.write(firstPath,Files.readAllBytes(secondPath));
        assertError("SECRET_STORE_UNAVAILABLE",()->store.confirm(first.secretRef(),20,1)); Files.write(firstPath,original);
        byte[] changed=original.clone(); changed[changed.length-1]^=1; Files.write(firstPath,changed);
        assertError("SECRET_STORE_UNAVAILABLE",()->store.confirm(first.secretRef(),20,1)); Files.write(firstPath,original);
        Path backup=root("backup.sealed"); String id=store.backup(backup); byte[] bytes=Files.readAllBytes(backup); bytes[bytes.length-1]^=1; Files.write(backup,bytes);
        assertError("SECRET_STORE_UNAVAILABLE",()->store("restored").restore(backup,new RestoreAuthority(id,Set.of())));
        assertEquals(0,store("restored").inventory(null,100).records().size());
    }

    @Test void unsafePermissionsSymlinksHardlinksAndReusedKeysAreRejectedWithoutDisablingOtherCapabilities() throws Exception {
        var store=store("vault"); assertTrue(store.ready());
        Files.setPosixFilePermissions(root("vault"),PosixFilePermissions.fromString("rwxr-x---")); assertFalse(store.ready());
        assertError("SECRET_STORE_UNAVAILABLE",()->store.inventory(null,1));
        Files.setPosixFilePermissions(root("vault"),PosixFilePermissions.fromString("rwx------"));
        var metadata=store.stage(request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))));
        Path record=root("vault").resolve(metadata.secretRef()+".secret"), copy=root("hardlink"); Files.createLink(copy,record);
        assertError("SECRET_STORE_UNAVAILABLE",()->store.confirm(metadata.secretRef(),20,1)); Files.delete(copy);
        Path link=root("linked"); Files.createSymbolicLink(link,root("vault")); assertFalse(store("linked").ready());
        assertFalse(ring("reused","a","a:"+AES,"f","f:"+AES).ready());
        assertFalse(new EncryptedVolumeSecretStore(JSON,root("outer-reused").toString(),"a","a:"+AES,"f","f:"+FP,"outer:"+FP).ready());
        assertFalse(ring("malformed","a","a:YWJj","f","f:"+FP).ready());
        assertFalse(new EncryptedVolumeSecretStore(JSON,"","a","a:"+AES,"f","f:"+FP).ready());
        assertError("VALIDATION_ERROR",()->store.confirm("../outside",20,1));
    }

    @Test void killedJvmAfterDurableStagingLeavesSameSnapshotForReconciliation() throws Exception {
        String command=UUID.randomUUID().toString(); Path volume=root("process-vault");
        Process process=new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","java").toString(),"-cp",
            System.getProperty("surefire.test.class.path",System.getProperty("java.class.path")),CrashWriter.class.getName(),volume.toString(),command).start();
        try {
            // Keys and secret are sent through stdin, never process arguments or output.
            process.getOutputStream().write((AES+"\n"+FP+"\n"+SECRET+"\n").getBytes(StandardCharsets.UTF_8)); process.getOutputStream().flush();
            var reader=new BufferedReader(new InputStreamReader(process.getInputStream(),StandardCharsets.UTF_8));
            String ref=assertTimeoutPreemptively(Duration.ofSeconds(15),reader::readLine);
            assertNotNull(ref); assertTrue(ref.startsWith("sv1.")); process.destroyForcibly(); assertTrue(process.waitFor(10,TimeUnit.SECONDS));
            var restarted=ring("process-vault","a","a:"+AES,"f","f:"+FP);
            var metadata=restarted.stage(request(command,999,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))));
            assertEquals(ref,metadata.secretRef()); assertEquals(1,metadata.credentialVersion()); assertTrue(restarted.confirm(ref,20,1));
            assertEquals(1,restarted.inventory(null,100).records().size());
        } finally { process.destroyForcibly(); }
    }

    @Test void prepareDoesNotWriteSnapshotAndRecoveryScanIsBounded() throws Exception {
        var store=store("vault"); var prepared=store.prepare(request(UUID.randomUUID().toString(),1,null,List.of(new Field("apiKey",Action.REPLACE,SECRET))));
        assertFalse(store.confirm(prepared.secretRef(),20,1)); assertEquals(0,store.inventory(null,100).records().size());
        for (int i=0;i<3;i++) store.stage(request(UUID.randomUUID().toString(),i+1,null,List.of(new Field("apiKey",Action.REPLACE,"secret"+i))));
        var first=store.inventory(null,2); assertEquals(2,first.records().size()); assertNotNull(first.nextCursor());
        var last=store.inventory(first.nextCursor(),2); assertEquals(1,last.records().size()); assertNull(last.nextCursor());
        assertError("VALIDATION_ERROR",()->store.inventory(null,101));
    }

    @Test void separateJvmWritersShareTheOsLockAndOriginalStamp() throws Exception {
        String command=UUID.randomUUID().toString(); Path volume=root("shared-process-vault");var processes=new ArrayList<Process>();
        try {
            for (int i=0;i<3;i++) processes.add(new ProcessBuilder(Path.of(System.getProperty("java.home"),"bin","java").toString(),"-cp",
                System.getProperty("surefire.test.class.path",System.getProperty("java.class.path")),ConcurrentWriter.class.getName(),volume.toString(),command,String.valueOf(i+1)).start());
            var readers=processes.stream().map(process->new BufferedReader(new InputStreamReader(process.getInputStream(),StandardCharsets.UTF_8))).toList();
            for (var reader:readers) assertEquals("READY",assertTimeoutPreemptively(Duration.ofSeconds(15),reader::readLine));
            for (var process:processes) {process.getOutputStream().write((AES+"\n"+FP+"\n"+SECRET+"\n").getBytes(StandardCharsets.UTF_8));process.getOutputStream().flush();}
            var records=new ArrayList<Metadata>();
            for (var reader:readers) {
                String ref=assertTimeoutPreemptively(Duration.ofSeconds(15),reader::readLine);assertTrue(ref.startsWith("sv1."));
                records.add(JSON.readValue(assertTimeoutPreemptively(Duration.ofSeconds(15),reader::readLine),Metadata.class));
            }
            for (Metadata record:records) assertEquals(records.getFirst(),record);
            assertEquals(1,store("shared-process-vault").inventory(null,100).records().size());
        } finally {for (var process:processes) {process.destroyForcibly();assertTrue(process.waitFor(10,TimeUnit.SECONDS));}}
    }

    public static class CrashWriter {
        public static void main(String[] args) throws Exception {
            var input=new BufferedReader(new InputStreamReader(System.in,StandardCharsets.UTF_8)); String aes=input.readLine(),fp=input.readLine(),secret=input.readLine();
            var store=new EncryptedVolumeSecretStore(JSON,args[0],"a","a:"+aes,"f","f:"+fp);
            var metadata=store.stage(request(args[1],args.length>2?Long.parseLong(args[2]):1,null,List.of(new Field("apiKey",Action.REPLACE,secret))));
            System.out.println(metadata.secretRef());System.out.println(JSON.writeValueAsString(metadata));System.out.flush(); input.readLine();
        }
    }
    public static class ConcurrentWriter {
        public static void main(String[] args) throws Exception {System.out.println("READY");System.out.flush();CrashWriter.main(args);}
    }
    private Path root(String name) throws Exception { return temporary.toRealPath().resolve(name); }
    private EncryptedVolumeSecretStore store(String name) throws Exception { return ring(name,"a","a:"+AES,"f","f:"+FP); }
    private EncryptedVolumeSecretStore ring(String name,String encryptionId,String encryption,String fingerprintId,String fingerprint) throws Exception {
        return new EncryptedVolumeSecretStore(JSON,root(name).toString(),encryptionId,encryption,fingerprintId,fingerprint);
    }
    private static Request request(String command,long version,Base base,List<Field> fields) { return new Request(1,7,command,20,base,version,Mutation.REPLACE,fields); }
    private static String key(int value) { byte[] bytes=new byte[32]; Arrays.fill(bytes,(byte)value); return Base64.getEncoder().encodeToString(bytes); }
    private interface CheckedAction { void run() throws Exception; }
    private static void assertError(String code,CheckedAction action) {
        var failure=assertThrows(EnterpriseException.class,action::run); assertEquals(code,failure.code());
        assertFalse(failure.getMessage().contains(SECRET)); assertNull(failure.getCause());
    }
    private String encryptionId(Metadata metadata,String name) throws Exception {
        ByteBuffer bytes=ByteBuffer.wrap(Files.readAllBytes(root(name).resolve(metadata.secretRef()+".secret"))); bytes.position(8);
        byte[] id=new byte[Short.toUnsignedInt(bytes.getShort())]; bytes.get(id); return new String(id,StandardCharsets.US_ASCII);
    }
    @SuppressWarnings("unchecked") private Map<String,String> values(Metadata metadata,String name,String encryptionKey) throws Exception {
        Path directory=root(name); String identity=new String(decrypt(Files.readAllBytes(directory.resolve(".identity")),"identity",AES),StandardCharsets.US_ASCII);
        byte[] plaintext=decrypt(Files.readAllBytes(directory.resolve(metadata.secretRef()+".secret")),"snapshot:"+identity+":"+metadata.secretRef(),encryptionKey);
        try { return (Map<String,String>)JSON.readValue(plaintext,Map.class).get("values"); } finally { Arrays.fill(plaintext,(byte)0); }
    }
    private static byte[] decrypt(byte[] envelope,String purpose,String key) throws Exception {
        ByteBuffer bytes=ByteBuffer.wrap(envelope); bytes.position(8); int length=Short.toUnsignedInt(bytes.getShort()); bytes.position(bytes.position()+length);
        byte[] nonce=new byte[12]; bytes.get(nonce); int header=bytes.position();
        Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.DECRYPT_MODE,new SecretKeySpec(Base64.getDecoder().decode(key),"AES"),new GCMParameterSpec(128,nonce));
        cipher.updateAAD(Arrays.copyOf(envelope,header)); cipher.updateAAD(purpose.getBytes(StandardCharsets.UTF_8));
        return cipher.doFinal(envelope,header,envelope.length-header);
    }
}
