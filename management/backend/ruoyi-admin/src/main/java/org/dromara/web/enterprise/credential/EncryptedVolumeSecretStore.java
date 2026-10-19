package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.EnterpriseActor;
import org.dromara.web.enterprise.command.CommandDigest;
import org.dromara.web.enterprise.integration.AiJson;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.json.JsonMapper;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Supplier;
import static org.dromara.web.enterprise.credential.SecretVersionStore.*;
import static java.nio.file.LinkOption.NOFOLLOW_LINKS;
import static java.nio.file.StandardOpenOption.*;

/** Single-machine durable adapter: AES-256-GCM, atomic fsync, OS locks, fixed versions and retained tombstones. */
@Component
@ConditionalOnProperty(name="enterprise.enabled", havingValue="true")
public final class EncryptedVolumeSecretStore implements SecretVersionStore,DeploymentSecretSource {
    private static final byte[] MAGIC="DWSS0001".getBytes(StandardCharsets.US_ASCII);
    private static final int MAX_DOCUMENT=1_048_576, MAX_BACKUP=268_435_456, MAX_RECORDS=100_000;
    private static final String IDENTITY=".identity", LOCK=".lock";
    private static final Set<java.nio.file.attribute.PosixFilePermission> DIRECTORY_MODE=PosixFilePermissions.fromString("rwx------");
    private static final Set<java.nio.file.attribute.PosixFilePermission> FILE_MODE=PosixFilePermissions.fromString("rw-------");
    private static final ConcurrentHashMap<Path,ReentrantLock> PROCESS_LOCKS=new ConcurrentHashMap<>();
    private final Path root;
    private final String currentEncryptionKey;
    private final Map<String,byte[]> encryptionKeys;
    private final SecretFingerprint fingerprints;
    private final boolean configurationValid;
    private final boolean writeKeysAvailable;
    private final JsonMapper json;
    private final SecretVolumeAuthority authority;
    private final ThreadLocal<Maintenance> maintenance=new ThreadLocal<>();
    private final SecureRandom random=new SecureRandom();

    public EncryptedVolumeSecretStore(JsonMapper json,String root,String currentEncryptionKey,String encryptionEntries,
        String currentFingerprintKey,String fingerprintEntries) {
        this(json,root,currentEncryptionKey,encryptionEntries,currentFingerprintKey,fingerprintEntries,"");
    }
    public EncryptedVolumeSecretStore(JsonMapper json,
        String root,String currentEncryptionKey,String encryptionEntries,String currentFingerprintKey,String fingerprintEntries,String outerCommandEntries) {
        this(json,root,currentEncryptionKey,encryptionEntries,currentFingerprintKey,fingerprintEntries,outerCommandEntries,null);
    }
    @Autowired
    public EncryptedVolumeSecretStore(JsonMapper json,
        @Value("${enterprise.ai.secrets.root:}") String root,
        @Value("${enterprise.ai.secrets.encryption-key-id:}") String currentEncryptionKey,
        @Value("${enterprise.ai.secrets.encryption-keys:}") String encryptionEntries,
        @Value("${enterprise.ai.secrets.fingerprint-key-id:}") String currentFingerprintKey,
        @Value("${enterprise.ai.secrets.fingerprint-keys:}") String fingerprintEntries,
        @Value("${enterprise.command.keys:}") String outerCommandEntries,SecretVolumeAuthority authority) {
        this.json=json; this.currentEncryptionKey=currentEncryptionKey; this.authority=authority;
        Map<String,byte[]> encryption=new HashMap<>(), fingerprint=new HashMap<>(); boolean valid=true; Path path=null;
        try {
            if (!root.isBlank()) {
                path=Path.of(root);
                if (!path.isAbsolute() || path.getNameCount()<2 || !path.equals(path.normalize())) throw new IllegalArgumentException();
            }
            encryption=parseKeys(encryptionEntries,true); fingerprint=parseKeys(fingerprintEntries,false);
            for (byte[] left:encryption.values()) for (byte[] right:fingerprint.values())
                if (MessageDigest.isEqual(left,right)) throw new IllegalArgumentException();
            Map<String,byte[]> outer=parseKeys(outerCommandEntries,false);
            for (byte[] key:outer.values()) {
                for (byte[] secretKey:encryption.values()) if (MessageDigest.isEqual(key,secretKey)) throw new IllegalArgumentException();
                for (byte[] secretKey:fingerprint.values()) if (MessageDigest.isEqual(key,secretKey)) throw new IllegalArgumentException();
            }
        } catch (RuntimeException failure) { valid=false; encryption.clear(); fingerprint.clear(); }
        this.root=path; this.configurationValid=valid;
        this.encryptionKeys=Map.copyOf(encryption);
        this.fingerprints=new SecretFingerprint(json,currentFingerprintKey,Map.copyOf(fingerprint));
        this.writeKeysAvailable=encryption.containsKey(currentEncryptionKey) && fingerprint.containsKey(currentFingerprintKey);
    }

    @Override public Metadata prepare(Request input) {
        Request request=SecretFingerprint.normalize(input);
        return locked(() -> prepareLocked(request,null));
    }
    @Override public void consume(org.dromara.web.enterprise.deployment.DeploymentLoadAuthority.Grant grant,DeploymentSecretSource.Consumer consumer) {
        if(grant==null || consumer==null) throw AiJson.invalid();
        if(org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Consume deployment material outside the business transaction");
        grant.requireCurrent();var copies=new TreeMap<String,Map<String,char[]>>();
        try {
            locked(()-> {
                String volume=identity();
                for(var route:grant.release().manifest().routes()) {
                    if(copies.containsKey(route.secretRef())) continue;
                    var document=requiredDocument(route.secretRef(),volume);var metadata=document.metadata();
                    if(metadata.state()!=State.STAGED || metadata.providerId()!=Long.parseLong(route.providerId())
                        || metadata.credentialVersion()!=Long.parseLong(route.credentialVersion())) throw unavailable();
                    var values=new TreeMap<String,char[]>();copies.put(route.secretRef(),Collections.unmodifiableMap(values));
                    document.values().forEach((field,value)->values.put(field,value.toCharArray()));
                }
                return null;
            });
            // No PG or physical vault lock crosses the loader callback.
            grant.requireCurrent();consumer.accept(Collections.unmodifiableMap(copies));
        }finally {copies.values().forEach(fields->fields.values().forEach(value->Arrays.fill(value,'\0')));}
    }
    @Override public Metadata stage(Request input) {
        Request request=SecretFingerprint.normalize(input);
        return stage(request,null);
    }
    @Override public Metadata prepareClaimed(Request input,UnboundClaim claim) {
        Request request=SecretFingerprint.normalize(input); Metadata original=verifyUnbound(request,claim);
        return locked(() -> prepareLocked(request,original));
    }
    @Override public Metadata stageClaimed(Request input,UnboundClaim claim) {
        Request request=SecretFingerprint.normalize(input); Metadata original=verifyUnbound(request,claim);
        return stage(request,original);
    }
    @Override public void verifyClaim(Request input,Metadata original) {
        Request request=SecretFingerprint.normalize(input);
        if (original==null || !SecretFingerprint.reference(request).equals(original.secretRef())) throw CommandDigest.unavailable();
        verifyRequest(request,original);
    }
    private Metadata verifyUnbound(Request request,UnboundClaim claim) {
        if (claim==null || claim.metadata()==null || claim.metadata().state()!=State.STAGED || claim.metadata().destroyedAt()!=null
            || claim.metadata().destructionId()!=null || !SecretFingerprint.reference(request).equals(claim.metadata().secretRef())) throw CommandDigest.unavailable();
        verifyRequest(request,claim.metadata()); return claim.metadata();
    }
    private Metadata stage(Request request,Metadata original) {
        return locked(() -> {
            String identity=identity(); String ref=SecretFingerprint.reference(request);
            Document existing=optionalDocument(ref,identity);
            if (existing!=null) { verifyRequest(request,existing.metadata()); requireSameClaim(existing.metadata(),original); return existing.metadata(); }
            Metadata prepared=prepareLocked(request,original);
            var values=new TreeMap<String,String>();
            if (request.base()!=null) values.putAll(requiredBase(request,identity).values());
            for (Field field:request.fields()) switch (field.action()) {
                case KEEP -> { }
                case REPLACE -> values.put(field.field(),field.value());
                case DELETE -> values.remove(field.field());
            }
            if (!prepared.fieldNames().equals(List.copyOf(values.keySet()))) throw unavailable();
            writeDocument(new Document(prepared,values),identity);
            // Re-open and authenticate the committed file before acknowledging durable staging.
            Document committed=requiredDocument(ref,identity); verifyRequest(request,committed.metadata());
            return committed.metadata();
        });
    }
    private Metadata prepareLocked(Request request,Metadata original) {
        String identity=identity(), ref=SecretFingerprint.reference(request);
        Document existing=optionalDocument(ref,identity);
        if (existing!=null) { verifyRequest(request,existing.metadata()); requireSameClaim(existing.metadata(),original); return existing.metadata(); }
        var fields=new TreeSet<String>();
        if (request.base()!=null) fields.addAll(requiredBase(request,identity).metadata().fieldNames());
        for (Field field:request.fields()) {
            if (field.action()==Action.REPLACE) fields.add(field.field());
            else if (field.action()==Action.DELETE) {
                if (!fields.remove(field.field())) throw AiJson.invalid();
            }
        }
        if (fields.size()>32) throw AiJson.invalid();
        if (original!=null) {
            if (!original.fieldNames().equals(List.copyOf(fields))) throw CommandDigest.unavailable();
            return original;
        }
        return new Metadata(request.instanceId(),request.actorId(),request.commandId(),request.providerId(),
            request.base()==null?null:request.base().credentialVersion(),request.credentialVersion(),ref,fingerprints.create(request),
            List.copyOf(fields),State.STAGED,Instant.now().toString(),null,null);
    }
    private static void requireSameClaim(Metadata metadata,Metadata original) {
        if (original!=null && !sameIdentity(metadata,original)) throw CommandDigest.unavailable();
    }
    private void verifyRequest(Request request,Metadata metadata) {
        if (metadata.instanceId()!=request.instanceId() || metadata.actorId()!=request.actorId() || metadata.providerId()!=request.providerId()
            || !metadata.commandId().equals(request.commandId())
            || !Objects.equals(metadata.baseCredentialVersion(),request.base()==null?null:request.base().credentialVersion())) throw CommandDigest.conflict();
        fingerprints.verify(request,metadata.fingerprint());
    }
    private Document requiredBase(Request request,String identity) {
        Document base=requiredDocument(request.base().secretRef(),identity);
        requireOwner(base.metadata(),request.instanceId(),request.providerId(),request.base().credentialVersion());
        if (base.metadata().state()!=State.STAGED) throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",409,"指定凭据版本已销毁");
        return base;
    }

    @Override public Metadata inspect(String ref) {
        requireReference(ref);
        return locked(() -> { Document document=optionalDocument(ref,identity()); return document==null?null:document.metadata(); });
    }
    @Override public boolean confirm(String ref,long providerId,long version) {
        requireReference(ref);
        return locked(() -> {
            Document document=optionalDocument(ref,identity());
            if (document==null) return false;
            requireOwner(document.metadata(),instanceOf(ref),providerId,version);
            return document.metadata().state()==State.STAGED;
        });
    }
    @Override public Metadata destroy(DestroyPermit permit) {
        if (permit==null) throw AiJson.invalid();
        requireReference(permit.secretRef()); String destruction=AiJson.uuid(permit.destructionId()).toString();
        return locked(() -> {
            String identity=identity(); Document document=requiredDocument(permit.secretRef(),identity);
            Metadata original=document.metadata(); requireOwner(original,instanceOf(permit.secretRef()),permit.providerId(),permit.credentialVersion());
            if (original.state()==State.DESTROYED) return original;
            Metadata tombstone=tombstone(original,destruction);
            writeDocument(new Document(tombstone,Map.of()),identity);
            return requiredDocument(permit.secretRef(),identity).metadata();
        });
    }
    @Override public Inventory inventory(String cursor,int limit) {
        if (limit<1 || limit>100 || cursor!=null && !SecretFingerprint.validRef(cursor)) throw AiJson.invalid();
        return locked(() -> {
            String identity=identity(); List<String> refs=references();
            var selected=refs.stream().filter(ref -> cursor==null || ref.compareTo(cursor)>0).limit(limit+1L).toList();
            var records=selected.stream().limit(limit).map(ref -> requiredDocument(ref,identity).metadata()).toList();
            return new Inventory(records,selected.size()>limit?records.getLast().secretRef():null);
        });
    }
    @Override public boolean ready() {
        if (!configurationValid || root==null || !writeKeysAvailable) return false;
        try { return locked(() -> { identity(); return true; }); } catch (EnterpriseException failure) { return false; }
    }

    @Override public String backup(Path destination) {
        requireOperationalContext();
        return locked(() -> {
            String identity=identity(); String id=UUID.randomUUID().toString(); var records=new ArrayList<BackupRecord>(); long size=0;
            validateRequired(identity);
            for (String ref:references()) {
                byte[] bytes=readFile(recordPath(ref),MAX_DOCUMENT); readDocument(bytes,ref,identity);
                size+=bytes.length; if (size>MAX_BACKUP/2) throw unavailable();
                records.add(new BackupRecord(ref,Base64.getEncoder().encodeToString(bytes)));
            }
            byte[] plain=json.writeValueAsBytes(new Backup(id,1,identity,Instant.now().toString(),List.copyOf(records)));
            try {
                byte[] sealed=seal(plain,"backup"); if (sealed.length>MAX_BACKUP) throw unavailable();
                writeExternal(destination,sealed,false); return id;
            } finally { Arrays.fill(plain,(byte)0); }
        });
    }
    @Override public void restore(Path source,RestoreAuthority authority) {
        requireOperationalContext();
        if (authority==null || authority.destroyedRefs()==null || authority.destroyedRefs().stream().anyMatch(ref -> !SecretFingerprint.validRef(ref))) throw AiJson.invalid();
        String backupId=AiJson.uuid(authority.backupId()).toString();
        locked(() -> {
            if (this.authority!=null && !authority.destroyedRefs().equals(this.authority.destroyedReferences(maintenance.get()))) throw unavailable();
            Map<String,String> destructionIds=this.authority==null?Map.of():this.authority.destructionIds(maintenance.get());
            byte[] plain=open(readFile(source,MAX_BACKUP),"backup"); Backup backup;
            try { backup=json.readValue(plain,Backup.class); } finally { Arrays.fill(plain,(byte)0); }
            if (backup.format()!=1 || !backupId.equals(backup.id()) || backup.records()==null || backup.records().size()>MAX_RECORDS
                || backup.identity()==null || !backup.identity().matches("[0-9a-f-]{36}")) throw unavailable();
            if (this.authority!=null && !maintenance.get().volumeId().equals(backup.identity())) throw unavailable();
            String current=optionalIdentity();
            if (current!=null && !current.equals(backup.identity()) || current==null && !references().isEmpty() && this.authority==null) throw unavailable();
            // The authenticated PG identity can recover a lost marker without inventing a new identity.
            String mergeIdentity=current==null && this.authority!=null?maintenance.get().volumeId():current;
            // Validate the entire archive and immutable merge before exposing any restored record.
            var restored=new LinkedHashMap<String,Document>();
            for (BackupRecord record:backup.records()) {
                requireReference(record.ref()); byte[] bytes=Base64.getDecoder().decode(record.bytes());
                if (bytes.length>MAX_DOCUMENT) throw unavailable();
                Document incoming=readDocument(bytes,record.ref(),backup.identity());
                Document local=mergeIdentity==null?null:optionalDocument(record.ref(),mergeIdentity);
                if (local!=null) {
                    if (!sameIdentity(local.metadata(),incoming.metadata())) throw unavailable();
                    if (local.metadata().state()==State.DESTROYED) incoming=local;
                    else if (incoming.metadata().state()!=State.DESTROYED && !local.values().equals(incoming.values())) throw unavailable();
                }
                if (authority.destroyedRefs().contains(record.ref()) && (incoming.metadata().state()!=State.DESTROYED
                    || destructionIds.containsKey(record.ref()) && !destructionIds.get(record.ref()).equals(incoming.metadata().destructionId())))
                    incoming=new Document(tombstone(incoming.metadata(),destructionIds.getOrDefault(record.ref(),backupId)),Map.of());
                if (restored.putIfAbsent(record.ref(),incoming)!=null) throw unavailable();
            }
            if (mergeIdentity!=null) for (String ref:references()) {
                if (!restored.containsKey(ref) && authority.destroyedRefs().contains(ref)) {
                    Document local=requiredDocument(ref,mergeIdentity);
                    restored.put(ref,local.metadata().state()==State.DESTROYED && (!destructionIds.containsKey(ref)
                        || destructionIds.get(ref).equals(local.metadata().destructionId()))?local:new Document(tombstone(local.metadata(),destructionIds.getOrDefault(ref,backupId)),Map.of()));
                }
            }
            if (current==null) writeIdentity(backup.identity());
            for (Document document:restored.values()) writeDocument(document,backup.identity());
            return null;
        });
    }
    /** Host operations only. No Web endpoint accepts maintenance ownership or backup paths. */
    public Maintenance pause(String requestId) {
        if (authority==null) throw unavailable();
        return locked(() -> authority.pause(optionalIdentity(),requestId));
    }
    public Maintenance pause(String requestId,EnterpriseActor operator,String reason) {
        if (authority==null) throw unavailable();
        return locked(() -> authority.pause(optionalIdentity(),requestId,operator,reason));
    }
    public void resume(Maintenance permit) {
        resume(permit,null,null);
    }
    public void resume(Maintenance permit,EnterpriseActor operator,String reason) {
        if (authority==null) throw unavailable();
        if (authority.completed(permit)) return;
        withMaintenance(permit,() -> locked(() -> {
            var frozen=authority.requireMaintenance(permit);
            String identity=optionalIdentity();
            if (!permit.volumeId().equals(identity)) throw unavailable();
            for (String ref:references()) requiredDocument(ref,identity);
            validateRequired(identity);
            if (operator==null) authority.resume(permit,frozen.version());
            else authority.resume(permit,frozen.version(),operator,reason);
            return null;
        }));
    }
    public Inventory inventory(String cursor,int limit,Maintenance permit) { return withMaintenance(permit,() -> inventory(cursor,limit)); }
    public String backup(Path destination,Maintenance permit) { return withMaintenance(permit,() -> backup(destination)); }
    /** Authenticate the backup's fixed ID after an interrupted command without rewriting it or opening the volume. */
    public String backupId(Path source,Maintenance permit) {
        return withMaintenance(permit,() -> locked(() -> {
            byte[] plain=open(readFile(source,MAX_BACKUP),"backup");Backup backup;
            try {backup=json.readValue(plain,Backup.class);} finally {Arrays.fill(plain,(byte)0);}
            if(backup.format()!=1 || !permit.volumeId().equals(backup.identity()) || backup.records()==null || backup.records().size()>MAX_RECORDS) throw unavailable();
            return AiJson.uuid(backup.id()).toString();
        }));
    }
    public void restore(Path source,String backupId,Maintenance permit) {
        withMaintenance(permit,() -> {
            restore(source,new RestoreAuthority(backupId,authority.destroyedReferences(permit))); return null;
        });
    }
    private <T> T withMaintenance(Maintenance permit,Supplier<T> action) {
        if (authority==null || maintenance.get()!=null) throw unavailable();
        authority.requireMaintenance(permit); maintenance.set(permit);
        try { return action.get(); } finally { maintenance.remove(); }
    }
    private void requireOperationalContext() {
        if (authority!=null && maintenance.get()==null) throw new EnterpriseException("SECRET_VOLUME_MAINTENANCE_REQUIRED",503,"凭据卷备份和恢复需要持久停写保护");
    }
    private void validateRequired(String identity) {
        if (authority==null) return;
        for (Metadata expected:authority.requiredRecords(maintenance.get())) {
            Document actual=requiredDocument(expected.secretRef(),identity);
            if (actual.metadata().state()!=State.STAGED || !sameIdentity(actual.metadata(),expected)) throw unavailable();
        }
    }
    private static boolean sameIdentity(Metadata left,Metadata right) {
        return left.instanceId()==right.instanceId() && left.actorId()==right.actorId() && left.commandId().equals(right.commandId())
            && left.providerId()==right.providerId() && Objects.equals(left.baseCredentialVersion(),right.baseCredentialVersion())
            && left.credentialVersion()==right.credentialVersion() && left.secretRef().equals(right.secretRef())
            && left.fingerprint().equals(right.fingerprint()) && left.fieldNames().equals(right.fieldNames())
            // PostgreSQL's JDBC timestamp write rounds nanoseconds to microseconds; legacy sealed files retain the original instant.
            && persistedTime(left.createdAt()).equals(persistedTime(right.createdAt()));
    }
    private static Instant persistedTime(String value) {
        return Instant.parse(value).plusNanos(500).truncatedTo(java.time.temporal.ChronoUnit.MICROS);
    }
    private static Metadata tombstone(Metadata original,String id) {
        return new Metadata(original.instanceId(),original.actorId(),original.commandId(),original.providerId(),original.baseCredentialVersion(),
            original.credentialVersion(),original.secretRef(),original.fingerprint(),original.fieldNames(),State.DESTROYED,
            original.createdAt(),Instant.now().toString(),id);
    }

    private <T> T locked(Supplier<T> action) {
        if (org.springframework.transaction.support.TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("凭据卷 I/O 不能在数据库持锁事务中执行");
        if (!configurationValid || root==null) throw unavailable();
        ReentrantLock process=PROCESS_LOCKS.computeIfAbsent(root,ignored -> new ReentrantLock()); process.lock();
        try {
            secureRoot(); Path lock=root.resolve(LOCK);
            if (!Files.exists(lock,NOFOLLOW_LINKS)) createFile(lock);
            secureFile(lock);
            try (FileChannel channel=FileChannel.open(lock,WRITE,NOFOLLOW_LINKS); var ignored=channel.lock()) {
                if (authority!=null && maintenance.get()!=null) authority.requireMaintenance(maintenance.get());
                return action.get();
            }
        } catch (EnterpriseException failure) { throw failure; }
        catch (Exception failure) { throw unavailable(); }
        finally { process.unlock(); }
    }
    private void secureRoot() throws IOException {
        rejectSymlinks(root);
        if (!Files.exists(root,NOFOLLOW_LINKS)) Files.createDirectories(root,PosixFilePermissions.asFileAttribute(DIRECTORY_MODE));
        if (!Files.isDirectory(root,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(root,NOFOLLOW_LINKS).equals(DIRECTORY_MODE)) throw unavailable();
        requireOwner(root);
    }
    private static void rejectSymlinks(Path path) throws IOException {
        if (path==null || !path.isAbsolute() || !path.equals(path.normalize())) throw unavailable();
        Path current=path.getRoot();
        for (Path name:path) { current=current.resolve(name); if (Files.isSymbolicLink(current)) throw unavailable(); }
    }
    private static void requireOwner(Path path) throws IOException {
        var expected=path.getFileSystem().getUserPrincipalLookupService().lookupPrincipalByName(System.getProperty("user.name"));
        if (!Files.getOwner(path,NOFOLLOW_LINKS).equals(expected)) throw unavailable();
    }
    private static void secureFile(Path path) throws IOException {
        rejectSymlinks(path);
        if (!Files.isRegularFile(path,NOFOLLOW_LINKS) || !Files.getPosixFilePermissions(path,NOFOLLOW_LINKS).equals(FILE_MODE)
            || ((Number)Files.getAttribute(path,"unix:nlink",NOFOLLOW_LINKS)).longValue()!=1) throw unavailable();
        requireOwner(path);
    }
    private static void createFile(Path path) throws IOException {
        try { Files.createFile(path,PosixFilePermissions.asFileAttribute(FILE_MODE)); }
        catch (FileAlreadyExistsException race) { secureFile(path); }
    }
    private String identity() {
        String identity=optionalIdentity();
        if (authority!=null) {
            if (maintenance.get()!=null) {
                authority.requireMaintenance(maintenance.get());
                if (identity!=null && !maintenance.get().volumeId().equals(identity)) throw unavailable();
                return maintenance.get().volumeId();
            }
            var known=authority.current();
            if (known!=null) { authority.requireOpen(known,identity); return identity; }
            if (!authority.databaseEmpty()) throw new EnterpriseException("SECRET_VOLUME_REGISTRATION_REQUIRED",503,"已有凭据引用，需要维护人员核对原卷身份");
        }
        if (identity==null) { identity=UUID.randomUUID().toString(); writeIdentity(identity); }
        if (authority!=null) authority.initialize(identity);
        return identity;
    }
    private String optionalIdentity() {
        if (!Files.exists(root.resolve(IDENTITY),NOFOLLOW_LINKS)) return null;
        byte[] plain=open(readFile(root.resolve(IDENTITY),MAX_DOCUMENT),"identity");
        try {
            String id=new String(plain,StandardCharsets.US_ASCII);
            if (!id.matches("[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) throw unavailable(); return id;
        } finally { Arrays.fill(plain,(byte)0); }
    }
    private void writeIdentity(String id) { writeExternal(root.resolve(IDENTITY),seal(id.getBytes(StandardCharsets.US_ASCII),"identity"),true); }
    private Path recordPath(String ref) { requireReference(ref); return root.resolve(ref+".secret"); }
    private Document optionalDocument(String ref,String identity) {
        Path file=recordPath(ref); if (!Files.exists(file,NOFOLLOW_LINKS)) return null;
        return readDocument(readFile(file,MAX_DOCUMENT),ref,identity);
    }
    private Document requiredDocument(String ref,String identity) {
        Document document=optionalDocument(ref,identity);
        if (document==null) throw new EnterpriseException("CREDENTIAL_VERSION_UNAVAILABLE",503,"指定凭据版本暂时无法读取"); return document;
    }
    private Document readDocument(byte[] bytes,String ref,String identity) {
        byte[] plain=open(bytes,"snapshot:"+identity+":"+ref);
        try {
            Document document=json.readValue(plain,Document.class); Metadata metadata=document.metadata();
            if (metadata==null || !ref.equals(metadata.secretRef()) || metadata.instanceId()!=instanceOf(ref) || metadata.actorId()<1
                || metadata.providerId()<1 || metadata.credentialVersion()<1 || metadata.fingerprint()==null || metadata.state()==null
                || !ref.endsWith("."+AiJson.uuid(metadata.commandId()).toString()) || metadata.fieldNames()==null
                || metadata.fieldNames().size()>32 || !metadata.fieldNames().equals(metadata.fieldNames().stream().distinct().sorted().toList())
                || document.values()==null || document.values().size()>32
                || metadata.state()==State.STAGED && (!metadata.fieldNames().equals(document.values().keySet().stream().sorted().toList())
                    || metadata.destroyedAt()!=null || metadata.destructionId()!=null)
                || metadata.state()==State.DESTROYED && (!document.values().isEmpty() || metadata.destroyedAt()==null || metadata.destructionId()==null)) throw unavailable();
            Instant.parse(metadata.createdAt());
            return document;
        } finally { Arrays.fill(plain,(byte)0); }
    }
    private void writeDocument(Document document,String identity) {
        byte[] plain=json.writeValueAsBytes(document);
        try { writeExternal(recordPath(document.metadata().secretRef()),seal(plain,"snapshot:"+identity+":"+document.metadata().secretRef()),true); }
        finally { Arrays.fill(plain,(byte)0); }
    }
    private List<String> references() {
        try (var files=Files.newDirectoryStream(root,"*.secret")) {
            var refs=new TreeSet<String>();
            for (Path file:files) {
                String name=file.getFileName().toString(); String ref=name.substring(0,name.length()-7); requireReference(ref);
                secureFile(file); refs.add(ref); if (refs.size()>MAX_RECORDS) throw unavailable();
            }
            return List.copyOf(refs);
        } catch (IOException failure) { throw unavailable(); }
    }
    private static byte[] readFile(Path path,int maximum) {
        try {
            secureFile(path);
            try (FileChannel channel=FileChannel.open(path,READ,NOFOLLOW_LINKS)) {
                long size=channel.size(); if (size<1 || size>maximum) throw unavailable(); ByteBuffer bytes=ByteBuffer.allocate((int)size);
                while (bytes.hasRemaining()) if (channel.read(bytes)<0) throw unavailable();
                if (channel.size()!=size) throw unavailable(); return bytes.array();
            }
        } catch (IOException failure) { throw unavailable(); }
    }
    private static void writeExternal(Path path,byte[] bytes,boolean replace) {
        Path temporary=null;
        try {
            rejectSymlinks(path); Path parent=path.getParent();
            if (parent==null || !Files.isDirectory(parent,NOFOLLOW_LINKS)) throw unavailable();
            if (Files.exists(path,NOFOLLOW_LINKS)) { if (!replace) throw unavailable(); secureFile(path); }
            temporary=Files.createTempFile(parent,".secret-pending-",".tmp",PosixFilePermissions.asFileAttribute(FILE_MODE));
            try (FileChannel channel=FileChannel.open(temporary,WRITE,NOFOLLOW_LINKS)) {
                ByteBuffer buffer=ByteBuffer.wrap(bytes); while (buffer.hasRemaining()) channel.write(buffer); channel.force(true);
            }
            if (replace) Files.move(temporary,path,StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);
            else {
                // Atomic CREATE_NEW publication. ATOMIC_MOVE alone may overwrite an existing target on Unix.
                Files.createLink(path,temporary); Files.delete(temporary);
            }
            temporary=null;
            try (FileChannel directory=FileChannel.open(parent,READ)) { directory.force(true); }
        } catch (IOException failure) { throw unavailable(); }
        finally { if (temporary!=null) try { Files.deleteIfExists(temporary); } catch (IOException ignored) { } }
    }
    private byte[] seal(byte[] plaintext,String purpose) {
        byte[] key=encryptionKeys.get(currentEncryptionKey); if (key==null) throw unavailable();
        try {
            byte[] id=currentEncryptionKey.getBytes(StandardCharsets.US_ASCII),nonce=new byte[12]; random.nextBytes(nonce);
            var header=ByteBuffer.allocate(MAGIC.length+2+id.length+12).put(MAGIC).putShort((short)id.length).put(id).put(nonce).array();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,nonce));
            cipher.updateAAD(header); cipher.updateAAD(purpose.getBytes(StandardCharsets.UTF_8)); byte[] ciphertext=cipher.doFinal(plaintext);
            return ByteBuffer.allocate(header.length+ciphertext.length).put(header).put(ciphertext).array();
        } catch (Exception failure) { throw unavailable(); }
    }
    private byte[] open(byte[] envelope,String purpose) {
        try {
            ByteBuffer buffer=ByteBuffer.wrap(envelope); byte[] magic=new byte[MAGIC.length]; buffer.get(magic);
            if (!Arrays.equals(MAGIC,magic)) throw unavailable(); int length=Short.toUnsignedInt(buffer.getShort());
            if (length<1 || length>64 || buffer.remaining()<length+12+16) throw unavailable();
            byte[] id=new byte[length]; buffer.get(id); byte[] key=encryptionKeys.get(new String(id,StandardCharsets.US_ASCII));
            if (key==null) throw unavailable(); byte[] nonce=new byte[12]; buffer.get(nonce); int headerLength=buffer.position();
            Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.DECRYPT_MODE,new SecretKeySpec(key,"AES"),new GCMParameterSpec(128,nonce));
            cipher.updateAAD(Arrays.copyOf(envelope,headerLength)); cipher.updateAAD(purpose.getBytes(StandardCharsets.UTF_8));
            return cipher.doFinal(envelope,headerLength,envelope.length-headerLength);
        } catch (Exception failure) { throw unavailable(); }
    }
    private static Map<String,byte[]> parseKeys(String entries,boolean aes) {
        var keys=new HashMap<String,byte[]>();
        if (!entries.isBlank()) for (String entry:entries.split(",",-1)) {
            String[] parts=entry.split(":",-1);
            if (parts.length!=2 || !parts[0].matches("[A-Za-z0-9._-]{1,64}")) throw new IllegalArgumentException();
            byte[] bytes=Base64.getDecoder().decode(parts[1]);
            if ((aes?bytes.length!=32:bytes.length<32) || keys.putIfAbsent(parts[0],bytes)!=null) throw new IllegalArgumentException();
        }
        return keys;
    }
    private static void requireReference(String ref) { if (!SecretFingerprint.validRef(ref)) throw AiJson.invalid(); }
    private static long instanceOf(String ref) { return Long.parseLong(ref.split("\\.")[1]); }
    private static void requireOwner(Metadata metadata,long instance,long provider,long version) {
        if (metadata.instanceId()!=instance || metadata.providerId()!=provider || metadata.credentialVersion()!=version)
            throw new EnterpriseException("CREDENTIAL_REFERENCE_MISMATCH",409,"指定凭据版本与 Provider 不匹配");
    }
    static EnterpriseException unavailable() { return new EnterpriseException("SECRET_STORE_UNAVAILABLE",503,"凭据持久存储暂时不可用，请保留原操作编号"); }
    private record Document(Metadata metadata,Map<String,String> values) {
        @Override public String toString() { return "SecretDocument[values=<redacted>]"; }
    }
    private record BackupRecord(String ref,String bytes) { }
    private record Backup(String id,int format,String identity,String createdAt,List<BackupRecord> records) { }
}
