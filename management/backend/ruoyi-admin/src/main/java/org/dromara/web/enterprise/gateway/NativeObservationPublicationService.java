package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import static org.dromara.web.enterprise.gateway.NativeFleetCodec.*;

/** Publishes one collector's linked originals atomically, without extending freshness or granting qualification. */
@Service @ConditionalOnProperty(name="enterprise.enabled",havingValue="true")
public final class NativeObservationPublicationService {
    /** Exact original bytes; caller changes cannot alter a pending publication. */
    public record SignedOriginal(String signature,byte[] raw) {
        public SignedOriginal {require(raw!=null && raw.length<=MAX_SNAPSHOT);raw=raw.clone();}
        @Override public byte[] raw(){return raw.clone();}
    }
    public record Batch(SignedOriginal fleet,SignedOriginal census,SignedOriginal pidMap,SignedOriginal ingress) { }
    public record Receipt(NativeFleetContracts.Receipt fleet,NativeProcessCensus.Receipt census,
        NativeHostPidMap.Receipt pidMap,NativeDirectIngress.Receipt ingress) { }
    private final EnterpriseStore store;
    private final NativeFleetService fleet;
    private final NativeProcessCensusService census;
    private final NativeHostPidMapService maps;
    private final NativeDirectIngressService ingress;

    public NativeObservationPublicationService(EnterpriseStore store,NativeFleetService fleet,NativeProcessCensusService census,
        NativeHostPidMapService maps,NativeDirectIngressService ingress) {
        this.store=store;this.fleet=fleet;this.census=census;this.maps=maps;this.ingress=ingress;
    }
    /** Verify bounded signed originals before locking; all parent/current-actor checks and inserts share one commit. */
    public Receipt ingest(EnterpriseActor actor,String collector,Batch batch) {
        actor.requireAiAdmin();
        if(TransactionSynchronizationManager.isActualTransactionActive())
            throw new IllegalStateException("Observation publication requires its own commit boundary");
        require(batch!=null && batch.fleet()!=null && batch.census()!=null && batch.pidMap()!=null && batch.ingress()!=null);
        var a=fleet.prepare(actor,collector,batch.fleet().signature(),batch.fleet().raw());
        var b=census.prepare(actor,collector,batch.census().signature(),batch.census().raw());
        var c=maps.prepare(actor,collector,batch.pidMap().signature(),batch.pidMap().raw());
        var d=ingress.prepare(actor,collector,batch.ingress().signature(),batch.ingress().raw());
        require(a.snapshot().captureId().equals(b.census().sourceCaptureId()) && a.digest().equals(b.census().sourceSnapshotSha256())
            && b.census().captureId().equals(c.pidMap().censusCaptureId()) && b.digest().equals(c.pidMap().censusSha256())
            && a.snapshot().captureId().equals(d.document().sourceCaptureId()) && a.digest().equals(d.document().sourceSnapshotSha256()));
        return store.tx(()->new Receipt(fleet.commit(actor,a),census.commit(actor,b),maps.commit(actor,c),ingress.commit(actor,d)));
    }
}
