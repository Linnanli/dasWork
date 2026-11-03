package org.dromara.web.enterprise.model;

import org.dromara.web.enterprise.EnterpriseException;
import org.dromara.web.enterprise.gateway.NativeCostSchema;
import org.dromara.web.enterprise.gateway.NativeV1Contracts;
import org.dromara.web.enterprise.gateway.NativeWorkerChannelService;
import org.dromara.web.enterprise.integration.AiJson;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import tools.jackson.databind.json.JsonMapper;

import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.*;
import java.util.function.Consumer;
import static org.dromara.web.enterprise.model.NativeModelCatalogContracts.*;
import static org.junit.jupiter.api.Assertions.*;

/** Synthetic review fixtures exercise authority matching; they never establish supplier billing evidence. */
class NativeCnyPriceSourceTest {
    static final String ENTERPRISE="480e975e-bf37-43be-8df4-8766753e4598";
    static final AiJson JSON=new AiJson(JsonMapper.builder().build());
    private static final Instant NOW=Instant.parse("2026-10-22T01:00:00Z");
    @TempDir Path directory;

    @Test void exactIndependentReviewMatchesTheLoadedPriceAndRetainedEvidence() throws Exception {
        var source=load(directory,document(revision(),price(),cost(),NOW));
        var proof=source.observe(ENTERPRISE,revision(),price(),cost(),NOW);
        assertEquals(ENTERPRISE,proof.enterpriseId());assertEquals("902",proof.modelId());
        assertEquals("1",proof.priceRevision());assertEquals(0,proof.entryIndex());
        assertEquals(NativeCostSchema.pricingDigest(cost().pricing()),proof.pricingDigest());
        assertEquals(NOW.plusSeconds(120),proof.validUntil());
        assertTrue(proof.documentSha256().matches("[0-9a-f]{64}"));
        source.requireCurrent(proof,NOW);
        assertUnavailable(()->source.requireCurrent(proof,proof.validUntil()));
        assertUnavailable(()->source.requireCurrent(new NativeCnyPriceSource.Source("0".repeat(64),proof.entryIndex(),
            proof.enterpriseId(),proof.modelId(),proof.modelRevision(),proof.priceRevision(),proof.configDigest(),
            proof.effectiveCostDigest(),proof.pricingDigest(),proof.validUntil()),NOW));
    }

    @Test void absenceDoesNotSupplyAReviewAndPartialOrUnpinnedConfigurationFailsStartup() throws Exception {
        assertUnavailable(()->NativeCnyPriceSource.load("","",JSON).observe(ENTERPRISE,revision(),price(),cost(),NOW));
        Path file=Files.writeString(directory.resolve("review.json"),JSON.write(document(revision(),price(),cost(),NOW)));
        for(var input:List.of(new String[]{file.toString(),""},new String[]{"",sha(Files.readAllBytes(file))},
            new String[]{file.toString(),"0".repeat(64)},new String[]{"relative.json","a".repeat(64)})) {
            var failure=assertThrows(IllegalStateException.class,()->NativeCnyPriceSource.load(input[0],input[1],JSON));
            assertEquals("Native CNY price source deployment configuration unavailable",failure.getMessage());
        }
        Path link=Files.createSymbolicLink(directory.resolve("review-link.json"),file);
        assertThrows(IllegalStateException.class,()->NativeCnyPriceSource.load(link.toString(),sha(Files.readAllBytes(file)),JSON));
    }

    @Test void pinCoversExactBytesAndDecodedDocumentMustBeStrict() throws Exception {
        String valid=JSON.write(document(revision(),price(),cost(),NOW));
        for(String invalid:List.of(valid.replaceFirst("\\{","{\"unknown\":true,"),
            valid.replaceFirst("\\{","{\"schemaVersion\":1,"),valid+" {}",valid.replace("\"schemaVersion\":1","\"schemaVersion\":\"1\""))) {
            assertThrows(IllegalStateException.class,()->loadRaw(directory,invalid));
        }
        Path file=Files.writeString(directory.resolve("drift.json"),valid);
        String pin=sha(Files.readAllBytes(file));Files.writeString(file,valid+"\n");
        assertThrows(IllegalStateException.class,()->NativeCnyPriceSource.load(file.toString(),pin,JSON));
        byte[] malformed={(byte)0xc3,(byte)0x28};Path utf=Files.write(directory.resolve("utf.json"),malformed);
        assertThrows(IllegalStateException.class,()->NativeCnyPriceSource.load(utf.toString(),sha(malformed),JSON));
    }

    @Test void schemaIdentityCurrencyCoverageAndDuplicatePriceEntriesAreValidated() {
        for(Consumer<Map<String,Object>> change:List.<Consumer<Map<String,Object>>>of(
            d->d.put("schemaVersion",2),d->d.put("enterpriseId","not-an-instance"),d->d.put("revision",""),
            d->d.put("validUntil",d.get("issuedAt")),d->entry(d).put("currency","USD"),
            d->entry(d).put("coverage","INPUT_ONLY"),d->entry(d).put("modelId","0902"),
            d->entry(d).put("pricingDigest","bad"),d->entry(d).put("sourceDigests",List.of()),
            d->d.put("prices",List.of(entry(d),entry(d))))) {
            var document=document(revision(),price(),cost(),NOW);change.accept(document);
            assertThrows(IllegalStateException.class,()->load(directory,document));
        }
    }

    @Test void reviewRejectsAnotherInstanceTimeVersionDigestOrEvidence() throws Exception {
        var review=load(directory,document(revision(),price(),cost(),NOW));
        assertUnavailable(()->review.observe(UUID.randomUUID().toString(),revision(),price(),cost(),NOW));
        assertUnavailable(()->review.observe(ENTERPRISE,revision(),price(),cost(),NOW.minusSeconds(61)));
        assertUnavailable(()->review.observe(ENTERPRISE,revision(),price(),cost(),NOW.plusSeconds(120)));
        for(String field:List.of("modelId","modelRevision","priceRevision","configDigest","effectiveCostDigest","pricingDigest")) {
            var document=document(revision(),price(),cost(),NOW);
            entry(document).put(field,field.endsWith("Digest")?"d".repeat(64):"2");
            var changed=load(directory,document);
            assertUnavailable(()->changed.observe(ENTERPRISE,revision(),price(),cost(),NOW));
        }
        var document=document(revision(),price(),cost(),NOW);entry(document).put("sourceDigests",List.of("d".repeat(64)));
        var changed=load(directory,document);
        assertUnavailable(()->changed.observe(ENTERPRISE,revision(),price(),cost(),NOW));
    }

    @Test void originalDigestCannotMaskChangedActualPricingOrEvidenceCapturedAfterReview() throws Exception {
        var review=load(directory,document(revision(),price(),cost(),NOW));
        var changed=new NativeWorkerChannelService.CostExpectation(cost().effectiveCostDigest(),Map.of("input_cost_per_token",new BigDecimal("0.9")));
        assertUnavailable(()->review.observe(ENTERPRISE,revision(),price(),changed,NOW));
        var future=JSON.map(price());future.put("sourceRefs",List.of(new AiCatalogContracts.SourceView("1","synthetic","fixture only",
            "https://offline-contract.invalid/pricing",NOW.toString(),"c".repeat(64))));
        assertUnavailable(()->review.observe(ENTERPRISE,revision(),JSON.read(JSON.write(future),PriceView.class),cost(),NOW));
    }

    @Test void loadedPinnedSourceIsStableUntilRestartAndReloadRejectsChangedBytes() throws Exception {
        String text=JSON.write(document(revision(),price(),cost(),NOW));Path file=Files.writeString(directory.resolve("restart.json"),text);
        String pin=sha(Files.readAllBytes(file));var source=NativeCnyPriceSource.load(file.toString(),pin,JSON);
        Files.writeString(file,"{}");assertNotNull(source.observe(ENTERPRISE,revision(),price(),cost(),NOW));
        assertThrows(IllegalStateException.class,()->NativeCnyPriceSource.load(file.toString(),pin,JSON));
    }

    static Map<String,Object> currentDocument(String enterprise,String model,String provider,String providerConfigVersion,String upstream,String priceSource,Map<String,Object> pricing,Instant now){
        return new LinkedHashMap<>(Map.of("schemaVersion",2,"kind",NativeCnyPriceSource.CURRENT_KIND,"enterpriseId",enterprise,
            "revision","synthetic-current-review","issuedAt",now.minusSeconds(60).toString(),"validUntil",now.plusSeconds(3600).toString(),
            "currentPrices",List.of(new LinkedHashMap<>(Map.of("modelId",model,"providerId",provider,"providerConfigVersion",providerConfigVersion,"upstreamModel",upstream,
                "priceSource",priceSource,"pricingDigest",NativeCostSchema.pricingDigest(pricing),"sourceDigests",List.of("c".repeat(64)),
                "currency","CNY","coverage",NativeCnyPriceSource.COVERAGE)))));
    }
    @Test void currentRatesMatchIndependentReviewWithoutAnyPriceRevisionOrFreeze() throws Exception {
        var rates=Map.<String,Object>of("input_cost_per_token",new BigDecimal("0.000002"),"output_cost_per_token",BigDecimal.ZERO);
        var source=load(directory,currentDocument(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",rates,NOW));
        var proof=source.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",rates,NOW);
        source.requireCurrent(proof,NOW);assertEquals("CNY",proof.entry().currency());
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",Map.of("input_cost_per_token",new BigDecimal("0.000002")),NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",Map.of(),NOW));
        assertUnavailable(()->source.requireCurrent(proof,proof.validUntil()));
        assertUnavailable(()->source.observeCurrent(UUID.randomUUID().toString(),"902","20","1","openai/fixture","supplier-ref",rates,NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"903","20","1","openai/fixture","supplier-ref",rates,NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","21","1","openai/fixture","supplier-ref",rates,NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","20","2","openai/fixture","supplier-ref",rates,NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","20","1","openai/changed","supplier-ref",rates,NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","changed-ref",rates,NOW));
        assertUnavailable(()->source.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",rates,NOW.minusSeconds(61)));
    }
    @Test void newAndLegacyReviewEntriesCanCoexistButNeverSubstituteForEachOther() throws Exception {
        var doc=currentDocument(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",cost().pricing(),NOW);
        doc.put("prices",document(revision(),price(),cost(),NOW).get("prices"));
        var source=load(directory,doc);
        source.requireCurrent(source.observe(ENTERPRISE,revision(),price(),cost(),NOW),NOW);
        source.requireCurrent(source.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",cost().pricing(),NOW),NOW);
        var old=load(directory,document(revision(),price(),cost(),NOW));
        assertUnavailable(()->old.observeCurrent(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",cost().pricing(),NOW));
    }
    @Test void currentReviewRejectsIncompleteCurrencyCoverageIdentityAndUnpinnedInput(){
        for(Consumer<Map<String,Object>> change:List.<Consumer<Map<String,Object>>>of(
            d->d.put("kind",NativeCnyPriceSource.KIND),d->d.put("schemaVersion",1),d->d.put("currentPrices",List.of()),
            d->currentEntry(d).put("currency","USD"),d->currentEntry(d).put("coverage","INPUT_ONLY"),
            d->currentEntry(d).put("providerId","0"),d->currentEntry(d).put("sourceDigests",List.of("bad")),
            d->currentEntry(d).put("priceSource",""),d->d.put("currentPrices",List.of(currentEntry(d),currentEntry(d))))){
            var doc=currentDocument(ENTERPRISE,"902","20","1","openai/fixture","supplier-ref",cost().pricing(),NOW);change.accept(doc);
            assertThrows(IllegalStateException.class,()->load(directory,doc));
        }
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> currentEntry(Map<String,Object> document){return ((List<Map<String,Object>>)document.get("currentPrices")).getFirst();}

    static RevisionView revision() {
        return new RevisionView(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,"902","1","20","1","1",
            "offline-contract-fixture","fixture-1",List.of("TEXT"),4096L,1024L,List.of(),"a".repeat(64),List.of(),null,"ACKNOWLEDGED_ADOPTION_UNVERIFIED");
    }
    static PriceView price() {
        return new PriceView(NativeV1Contracts.VERSION,NativeV1Contracts.ExecutionBackend.LITELLM_DB_API,"100","902","1","1","CNY",
            NativeCostSchema.CATALOG_ID,NativeCostSchema.CATALOG_VERSION,NativeCostSchema.CATALOG_SHA256,"DECLARED_UNVERIFIED","b".repeat(64),
            List.of(),List.of(new AiCatalogContracts.SourceView("1","合成价格依据","仅用于测试独立审核匹配",
                "https://offline-contract.invalid/pricing","2026-10-01T00:00:00Z","c".repeat(64))),
            "2026-10-16T00:00:00Z","PROVIDED_UNVERIFIED",List.of(),null);
    }
    static NativeWorkerChannelService.CostExpectation cost() {
        return new NativeWorkerChannelService.CostExpectation("b".repeat(64),Map.of("input_cost_per_token",new BigDecimal("0.000002")));
    }
    static Map<String,Object> document(RevisionView revision,PriceView price,NativeWorkerChannelService.CostExpectation cost,Instant now) {
        var entry=new LinkedHashMap<String,Object>();entry.put("modelId",price.modelId());entry.put("modelRevision",price.modelRevision());
        entry.put("priceRevision",price.revision());entry.put("configDigest",revision.configDigest());entry.put("effectiveCostDigest",cost.effectiveCostDigest());
        entry.put("pricingDigest",NativeCostSchema.pricingDigest(cost.pricing()));entry.put("sourceDigests",price.sourceRefs().stream().map(AiCatalogContracts.SourceView::digest).toList());
        entry.put("currency","CNY");entry.put("coverage",NativeCnyPriceSource.COVERAGE);
        var document=new LinkedHashMap<String,Object>();document.put("schemaVersion",1);document.put("kind",NativeCnyPriceSource.KIND);
        document.put("enterpriseId",ENTERPRISE);document.put("revision","synthetic-review-1");document.put("issuedAt",now.minusSeconds(60).toString());
        document.put("validUntil",now.plusSeconds(120).toString());document.put("prices",List.of(entry));return document;
    }
    @SuppressWarnings("unchecked") private static Map<String,Object> entry(Map<String,Object> document) {
        return ((List<Map<String,Object>>)document.get("prices")).getFirst();
    }
    static NativeCnyPriceSource load(Path directory,Map<String,Object> document) throws Exception {return loadRaw(directory,JSON.write(document));}
    private static NativeCnyPriceSource loadRaw(Path directory,String text) throws Exception {
        Path file=Files.writeString(directory.resolve(UUID.randomUUID()+".json"),text,StandardCharsets.UTF_8);
        return NativeCnyPriceSource.load(file.toString(),sha(Files.readAllBytes(file)),JSON);
    }
    static String sha(byte[] bytes) throws Exception {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
    private static void assertUnavailable(org.junit.jupiter.api.function.Executable action) {
        assertEquals("NATIVE_CNY_SOURCE_UNVERIFIED",assertThrows(EnterpriseException.class,action).code());
    }
}
