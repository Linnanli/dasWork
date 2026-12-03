package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.util.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeModelAccessContractTest {
    @Test void emptyD01BlocksWithoutWritingNativeUnrestrictedModels(){
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of());
        assertTrue(scope.blocked());assertEquals(Map.of("team_id","dw-team","blocked",true),scope.updateBody());
    }
    @Test void routesAreAnImmutableExactSnapshotAndDoNotCarryBudgetOrOwnershipWrites(){
        var routes=new ArrayList<>(List.of("dw-model-42-r3-p2","dw-model-11-r1-p1","dw-model-42-r3-p2"));
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",routes);routes.clear();
        assertEquals(List.of("dw-model-11-r1-p1","dw-model-42-r3-p2"),scope.routes());assertFalse(scope.blocked());
        assertEquals(Map.of("team_id","dw-team","blocked",false,"models",scope.routes()),scope.updateBody());
        assertThrows(UnsupportedOperationException.class,()->scope.routes().clear());
        assertThrows(UnsupportedOperationException.class,()->scope.updateBody().clear());
    }
    @Test void nativeSpecialModelsWildcardsAndMalformedReservedRoutesAreRejected(){
        for(String route:List.of("*","all-team-models","all-proxy-models","no-default-models","dw-model-0","dw-model-042","dw-model-0-r1-p1","dw-model-42-r3","dw-model-42-r3-p0","dw-model-42/other"))
            assertThrows(EnterpriseException.class,()->new NativeModelAccessContract.TeamScope("dw-team","dw-org",List.of(route)));
        assertThrows(EnterpriseException.class,()->new NativeModelAccessContract.TeamScope("dw-team","dw-org",Arrays.asList((String)null)));
        assertThrows(EnterpriseException.class,()->new NativeModelAccessContract.TeamScope("dw-team","dw-org",null));
        assertThrows(EnterpriseException.class,()->new NativeModelAccessContract.TeamScope("dw-team","dw-org",Collections.nCopies(10_001,"dw-model-42-r3-p2")));
    }
    @Test void stableAndImportedRoutesShareTheExactTeamUpdateContract(){
        var routes=List.of("dw-model-42","dw-model-11-r1-p2","enterprise/deepseek-chat");
        var scope=new NativeModelAccessContract.TeamScope("dw-team","dw-org",routes);
        assertEquals(Map.of("team_id","dw-team","blocked",false,"models",List.of("dw-model-11-r1-p2","dw-model-42","enterprise/deepseek-chat")),scope.updateBody());
    }
}
