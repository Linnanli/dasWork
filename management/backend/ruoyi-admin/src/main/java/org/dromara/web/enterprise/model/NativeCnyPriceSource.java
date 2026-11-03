package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeCostSchema;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.integration.AiJson;

import java.nio.charset.StandardCharsets;
import java.nio.file.*;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;

/** Deployment-pinned review of exact CNY prices and their retained supplier evidence. No charge calculation. */
public final class NativeCnyPriceSource {
    public static final String KIND="DASWORK_NATIVE_CNY_PRICE_SOURCE_V1";
    public static final String CURRENT_KIND="DASWORK_NATIVE_CNY_PRICE_SOURCE_V2";
    public static final String COVERAGE="ALL_APPLICABLE_NATIVE_COST_FIELDS";
    public record Entry(String modelId,String modelRevision,String priceRevision,String configDigest,
        String effectiveCostDigest,String pricingDigest,List<String> sourceDigests,String currency,String coverage) { }
    /** Current reviews bind actual rates and supplier identity, without inventing a frozen price revision. */
    public record CurrentEntry(String modelId,String providerId,String providerConfigVersion,String upstreamModel,String pricingDigest,String priceSource,
        List<String> sourceDigests,String currency,String coverage) { }
    public record Document(Integer schemaVersion,String kind,String enterpriseId,String revision,String issuedAt,
        String validUntil,List<Entry> prices,List<CurrentEntry> currentPrices) {
        public Document(Integer schemaVersion,String kind,String enterpriseId,String revision,String issuedAt,String validUntil,List<Entry> prices){
            this(schemaVersion,kind,enterpriseId,revision,issuedAt,validUntil,prices,null);
        }
    }
    /** Internal proof bound to the pinned review entry; never a settlement or freeze proof. */
    public record Source(String documentSha256,int entryIndex,String enterpriseId,String modelId,
        String modelRevision,String priceRevision,String configDigest,String effectiveCostDigest,
        String pricingDigest,Instant validUntil) { }
    public record CurrentSource(String documentSha256,int entryIndex,String enterpriseId,CurrentEntry entry,Instant validUntil) { }
    private final Document document;
    private final String documentSha256;
    private NativeCnyPriceSource(Document document,String hash){this.document=document;this.documentSha256=hash;}

    /** Both empty means unconfigured. Partial, unpinned or malformed deployment inputs fail startup. */
    public static NativeCnyPriceSource load(String file,String pin,AiJson json) {
        try {
            if(file.isEmpty() && pin.isEmpty())return new NativeCnyPriceSource(null,null);
            require(pin.matches("[0-9a-f]{64}"));
            Path path=Path.of(file);
            require(path.isAbsolute() && !Files.isSymbolicLink(path) && Files.isRegularFile(path,LinkOption.NOFOLLOW_LINKS)
                && Files.size(path)>0 && Files.size(path)<=1_048_576);
            byte[] raw=Files.readAllBytes(path);require(raw.length<=1_048_576 && hash(raw).equals(pin));
            String text=StandardCharsets.UTF_8.newDecoder().decode(java.nio.ByteBuffer.wrap(raw)).toString();
            var value=json.read(text,Document.class);
            boolean legacy=Objects.equals(value.schemaVersion(),1) && KIND.equals(value.kind());
            boolean current=Objects.equals(value.schemaVersion(),2) && CURRENT_KIND.equals(value.kind());
            require(legacy || current);
            AiJson.uuid(value.enterpriseId());
            require(value.revision()!=null && value.revision().matches("[A-Za-z0-9][A-Za-z0-9_.-]{0,63}"));
            require(Instant.parse(value.issuedAt()).isBefore(Instant.parse(value.validUntil())));
            require(legacy?value.prices()!=null && !value.prices().isEmpty() && value.currentPrices()==null
                :value.currentPrices()!=null && !value.currentPrices().isEmpty());
            var legacyPrices=value.prices()==null?List.<Entry>of():value.prices();
            require(legacyPrices.size()<=256);
            var identities=new HashSet<String>();var entries=new ArrayList<Entry>();
            for(var entry:legacyPrices) {
                AiJson.version(entry.modelId(),false);AiJson.version(entry.modelRevision(),false);AiJson.version(entry.priceRevision(),false);
                require(identities.add(entry.modelId()+":"+entry.modelRevision()+":"+entry.priceRevision()));
                for(String digest:new String[]{entry.configDigest(),entry.effectiveCostDigest(),entry.pricingDigest()})require(digest!=null && digest.matches("[0-9a-f]{64}"));
                require("CNY".equals(entry.currency()) && COVERAGE.equals(entry.coverage())
                    && entry.sourceDigests()!=null && !entry.sourceDigests().isEmpty() && entry.sourceDigests().size()<=128);
                for(String digest:entry.sourceDigests())require(digest!=null && digest.matches("[0-9a-f]{64}"));
                entries.add(new Entry(entry.modelId(),entry.modelRevision(),entry.priceRevision(),entry.configDigest(),
                    entry.effectiveCostDigest(),entry.pricingDigest(),entry.sourceDigests().stream().sorted().toList(),entry.currency(),entry.coverage()));
            }
            var currentEntries=new ArrayList<CurrentEntry>();identities.clear();
            if(value.currentPrices()!=null){
                require(value.currentPrices().size()<=256);
                for(var entry:value.currentPrices()){
                    AiJson.version(entry.modelId(),false);AiJson.version(entry.providerId(),false);AiJson.version(entry.providerConfigVersion(),false);
                    require(identities.add(entry.modelId()) && entry.upstreamModel()!=null && entry.upstreamModel().matches("openai/[A-Za-z0-9][A-Za-z0-9._/-]{0,255}")
                        && entry.pricingDigest()!=null && entry.pricingDigest().matches("[a-f0-9]{64}")
                        && entry.priceSource()!=null && !entry.priceSource().isBlank() && entry.priceSource().length()<=2000
                        && "CNY".equals(entry.currency()) && COVERAGE.equals(entry.coverage())
                        && entry.sourceDigests()!=null && !entry.sourceDigests().isEmpty() && entry.sourceDigests().size()<=128);
                    for(String digest:entry.sourceDigests())require(digest!=null && digest.matches("[a-f0-9]{64}"));
                    currentEntries.add(new CurrentEntry(entry.modelId(),entry.providerId(),entry.providerConfigVersion(),entry.upstreamModel(),entry.pricingDigest(),entry.priceSource(),
                        entry.sourceDigests().stream().distinct().sorted().toList(),entry.currency(),entry.coverage()));
                }
            }
            return new NativeCnyPriceSource(new Document(value.schemaVersion(),value.kind(),value.enterpriseId(),value.revision(),
                value.issuedAt(),value.validUntil(),List.copyOf(entries),List.copyOf(currentEntries)),pin);
        }catch(Exception invalid){throw new IllegalStateException("Native CNY price source deployment configuration unavailable");}
    }

    /** Called only with a fresh, matched native sample. This is a review, never a charge calculation or a freeze. */
    public CurrentSource observeCurrent(String enterpriseId,String modelId,String providerId,String providerConfigVersion,String upstreamModel,String priceSource,
        Map<String,Object> pricing,Instant now){
        try{
            require(document!=null && document.enterpriseId().equals(enterpriseId) && !pricing.isEmpty()
                && !now.isBefore(Instant.parse(document.issuedAt())) && now.isBefore(Instant.parse(document.validUntil())));
            String digest=NativeCostSchema.pricingDigest(pricing);
            for(int index=0;index<document.currentPrices().size();index++){
                var entry=document.currentPrices().get(index);
                if(entry.modelId().equals(modelId) && entry.providerId().equals(providerId) && entry.providerConfigVersion().equals(providerConfigVersion) && entry.upstreamModel().equals(upstreamModel)
                    && entry.priceSource().equals(priceSource) && entry.pricingDigest().equals(digest))
                    return new CurrentSource(documentSha256,index,enterpriseId,entry,Instant.parse(document.validUntil()));
            }
        }catch(RuntimeException invalid){throw unavailable();}
        throw unavailable();
    }
    public void requireCurrent(CurrentSource source,Instant now){
        try{
            require(source!=null && document!=null && documentSha256.equals(source.documentSha256()) && document.enterpriseId().equals(source.enterpriseId())
                && !now.isBefore(Instant.parse(document.issuedAt())) && now.isBefore(Instant.parse(document.validUntil()))
                && source.validUntil().equals(Instant.parse(document.validUntil())) && source.entryIndex()>=0 && source.entryIndex()<document.currentPrices().size()
                && source.entry().equals(document.currentPrices().get(source.entryIndex())));
        }catch(RuntimeException invalid){throw unavailable();}
    }

    /** Call only after this exact effective price was observed in the native process configuration. */
    public Source observe(String enterpriseId,RevisionView revision,PriceView price,
        NativeWorkerChannelService.CostExpectation cost,Instant now) {
        try {
            require(document!=null && document.enterpriseId().equals(enterpriseId)
                && !now.isBefore(Instant.parse(document.issuedAt())) && now.isBefore(Instant.parse(document.validUntil())));
            require(revision!=null && price!=null && cost!=null && "CNY".equals(price.currency())
                && NativeV1Contracts.VERSION.equals(revision.contractVersion()) && NativeV1Contracts.VERSION.equals(price.contractVersion())
                && revision.executionBackend()==NativeV1Contracts.ExecutionBackend.LITELLM_DB_API
                && price.executionBackend()==NativeV1Contracts.ExecutionBackend.LITELLM_DB_API
                && price.modelId().equals(revision.modelId()) && price.modelRevision().equals(revision.revision())
                && price.effectiveCostDigest().equals(cost.effectiveCostDigest())
                && NativeCostSchema.CATALOG_ID.equals(price.costCatalogId()) && NativeCostSchema.CATALOG_VERSION.equals(price.costCatalogVersion())
                && NativeCostSchema.CATALOG_SHA256.equals(price.costCatalogDigest()) && price.sourceRefs()!=null && !price.sourceRefs().isEmpty());
            for(var source:price.sourceRefs())require(source.digest()!=null && source.digest().matches("[0-9a-f]{64}")
                && !Instant.parse(source.capturedAt()).isAfter(Instant.parse(document.issuedAt())));
            var sources=price.sourceRefs().stream().map(AiCatalogContracts.SourceView::digest).sorted().toList();
            String pricing=NativeCostSchema.pricingDigest(cost.pricing());
            for(int index=0;index<document.prices().size();index++) {
                var entry=document.prices().get(index);
                if(entry.modelId().equals(price.modelId()) && entry.modelRevision().equals(price.modelRevision())
                    && entry.priceRevision().equals(price.revision()) && entry.configDigest().equals(revision.configDigest())
                    && entry.effectiveCostDigest().equals(price.effectiveCostDigest()) && entry.pricingDigest().equals(pricing)
                    && entry.sourceDigests().equals(sources))return new Source(documentSha256,index,enterpriseId,price.modelId(),
                        price.modelRevision(),price.revision(),revision.configDigest(),price.effectiveCostDigest(),pricing,Instant.parse(document.validUntil()));
            }
        }catch(RuntimeException invalid){throw unavailable();}
        throw unavailable();
    }

    private static void require(boolean condition){if(!condition)throw new IllegalArgumentException();}

    /** Revalidate an original retained review against the currently pinned deployment document, without network I/O. */
    public void requireCurrent(Source source,Instant now) {
        try {
            require(source!=null && document!=null && documentSha256.equals(source.documentSha256())
                && document.enterpriseId().equals(source.enterpriseId())
                && !now.isBefore(Instant.parse(document.issuedAt())) && now.isBefore(Instant.parse(document.validUntil()))
                && source.entryIndex()>=0 && source.entryIndex()<document.prices().size());
            var entry=document.prices().get(source.entryIndex());
            require(source.equals(new Source(documentSha256,source.entryIndex(),document.enterpriseId(),entry.modelId(),
                entry.modelRevision(),entry.priceRevision(),entry.configDigest(),entry.effectiveCostDigest(),entry.pricingDigest(),
                Instant.parse(document.validUntil()))));
        }catch(RuntimeException invalid){throw unavailable();}
    }
    private static String hash(byte[] raw)throws Exception{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(raw));}
    public static EnterpriseException unavailable(){return new EnterpriseException("NATIVE_CNY_SOURCE_UNVERIFIED",409,"独立人民币价格依据尚未核验");}
}
