package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ManagedMcpTest {
    private final String id=UUID.randomUUID().toString();
    @Test void upgradeLegacySpecificationWithoutChangingIdentityOrExtendingExpiry() {
        var binding=new NativeV1Contracts.KeyBinding("dw-org","dw-user","dw-team",List.of("dw-leaf"),1,2);
        var original=NativeProtocolJson.read(NativeProtocolJson.write(Map.of(
            "sessionRef",UUID.randomUUID().toString(),"durationSeconds",60,"binding",binding,
            "routes",List.of("dw-model-2"))),NativeSessionKeyContract.Specification.class);
        assertTrue(original.mcpServers().isEmpty());
        var key=new LiteLlmAdminAdapter.NativeKey("f".repeat(64),original.alias(),Instant.now().plusSeconds(60));
        var update=new NativeSessionKeyContract.AccessUpdate(original,key,binding,original.routes(),List.of(id,id));
        assertEquals(List.of(id),update.mcpServers());
        assertEquals(List.of("/responses","/v1/responses","/mcp","/v1/mcp/user-credentials",
            "/v1/mcp/server/oauth/"+id+"/token","/v1/mcp/server/"+id+"/oauth-user-credential"),update.target().endpoints());
        assertFalse(update.target().sameAccess(original));
        assertTrue(Collections.disjoint(update.updateBody().keySet(),Set.of("duration","expires","new_key")));
        assertEquals(Map.of("mcp_servers",List.of(id)),update.target().generateBody().get("object_permission"));
        assertEquals(Map.of("mcp_servers",List.of("no-mcp-servers")),
            new NativeSessionKeyContract.AccessUpdate(original,key,binding,original.routes(),List.of()).updateBody().get("object_permission"));
        assertThrows(EnterpriseException.class,()->new NativeSessionKeyContract.AccessUpdate(original,key,binding,original.routes(),List.of("../key")));
    }

    @Test void updateClearsTheOtherEndpointAndPreviewDistinguishesErrorsFromEmptyTools() {
        var http=mock(LiteLlmAdminAdapter.class);
        var gateway=new ManagedMcpGateway(http);
        var draft=new ManagedMcpGateway.Draft(id,"示例","sample",null,null,"http","https://example.test/mcp",
            "none",null,null,null,null,null,null,List.of());
        var body=draft.body();
        assertTrue(body.containsKey("spec_path"));
        assertNull(body.get("spec_path"));
        var spec=new ManagedMcpGateway.Draft(id,"示例","sample",null,null,"openapi","https://example.test/spec",
            "none",null,null,null,null,null,null,List.of()).body();
        assertTrue(spec.containsKey("url"));
        assertNull(spec.get("url"));
        when(http.exchange(eq("POST"),eq("/mcp-rest/test/tools/list"),anyString()))
            .thenReturn(response(Map.of("error",true,"tools",List.of())))
            .thenReturn(response(Map.of("error",false,"tools",List.of())));
        assertThrows(EnterpriseException.class,()->gateway.test(draft,true));
        assertEquals(List.of(),gateway.test(draft,true));
    }

    private static LiteLlmAdminAdapter.Response response(Object value) {
        return new LiteLlmAdminAdapter.Response(200,NativeProtocolJson.write(value).getBytes(StandardCharsets.UTF_8));
    }

    @Test void unknownCreationIsReconciledByExactIdWithoutAnotherPost() {
        var http=mock(LiteLlmAdminAdapter.class);
        var gateway=new ManagedMcpGateway(http);
        var draft=new ManagedMcpGateway.Draft(null,"示例","sample",null,null,"http","https://example.test/mcp",
            "none",null,null,null,null,null,null,List.of());
        var rows=new ArrayList<Object>();
        when(http.exchange(eq("POST"),eq("/v1/mcp/server"),anyString())).thenAnswer(call->{
            rows.add(NativeProtocolJson.read(call.<String>getArgument(2).getBytes(StandardCharsets.UTF_8)));
            throw new EnterpriseException("NATIVE_CREDENTIAL_RESULT_UNKNOWN",503,"unknown");
        });
        when(http.exchange("GET","/v1/mcp/server",null)).thenAnswer(call->response(rows));
        var created=gateway.save(draft);
        assertEquals("示例",gateway.configurations().get(created).name());
        verify(http).exchange(eq("POST"),anyString(),anyString());
    }

    @Test void blockedEmployeeKeyPausesConnectorsWithoutDeletingTheGrant() {
        var http=mock(LiteLlmAdminAdapter.class);
        var api=new ManagedMcpGateway(http);
        var key="blocked".toCharArray();
        byte[] body="not-authorized".getBytes(StandardCharsets.UTF_8);
        when(http.employeeMcp("GET","/v1/mcp/user-credentials",null,key))
            .thenReturn(new LiteLlmAdminAdapter.Response(403,body));
        assertEquals("MCP_PAUSED",assertThrows(EnterpriseException.class,()->api.credentials(key)).code());
        assertArrayEquals(new byte[body.length],body);
        verify(http).employeeMcp("GET","/v1/mcp/user-credentials",null,key);
        verifyNoMoreInteractions(http);
    }

    @Test void nativeTokenBodyIsErasedAndMissingPersistenceFailsWithoutResubmission() {
        var http=mock(LiteLlmAdminAdapter.class);
        var api=new ManagedMcpGateway(http);
        char[] key="employee".toCharArray();
        byte[] token="secret".getBytes(StandardCharsets.UTF_8);
        when(http.employeeMcp(eq("POST"),eq("/v1/mcp/server/oauth/"+id+"/token"),anyString(),same(key)))
            .thenReturn(new LiteLlmAdminAdapter.Response(200,token));
        when(http.employeeMcp("GET","/v1/mcp/user-credentials",null,key))
            .thenReturn(new LiteLlmAdminAdapter.Response(200,"[]".getBytes(StandardCharsets.UTF_8)));
        assertThrows(EnterpriseException.class,()->api.exchange(key,id,"code","verifier","https://test.example/callback",null));
        assertArrayEquals(new byte[token.length],token);
        verify(http,times(2)).employeeMcp(anyString(),anyString(),any(),same(key));
        verifyNoMoreInteractions(http);
    }

    @Test void rejectBindingsWhichWouldInvalidateTheDesktopAppSnapshot() {
        assertThrows(EnterpriseException.class,()->new ManagedMcpRepository.Binding("m","plugin","x".repeat(301)));
        assertThrows(EnterpriseException.class,()->new ManagedMcpRepository.Binding("m","plugin","示".repeat(100)));
        assertThrows(EnterpriseException.class,()->new ManagedMcpRepository.Binding("wrong ","plugin","app"));
    }

    @Test void confirmDeleteAfterUnknownResultOrAlreadyAbsentWithoutRepeatingTheWrite() {
        var http=mock(LiteLlmAdminAdapter.class);
        var gateway=new ManagedMcpGateway(http);
        var path="/v1/mcp/server/"+id;
        when(http.exchange("DELETE",path,null))
            .thenThrow(new EnterpriseException("NATIVE_CREDENTIAL_RESULT_UNKNOWN",503,"unknown"))
            .thenReturn(new LiteLlmAdminAdapter.Response(404,new byte[0]));
        when(http.exchange("GET","/v1/mcp/server",null))
            .thenReturn(new LiteLlmAdminAdapter.Response(200,
                NativeProtocolJson.write(List.of(Map.of("server_id",id))).getBytes(StandardCharsets.UTF_8)))
            .thenReturn(new LiteLlmAdminAdapter.Response(200,"[]".getBytes(StandardCharsets.UTF_8)));
        assertThrows(EnterpriseException.class,()->gateway.delete(id));
        verify(http).exchange("DELETE",path,null);
        gateway.delete(id);
        verify(http,times(2)).exchange("GET","/v1/mcp/server",null);
        verify(http,times(2)).exchange("DELETE",path,null);
    }

    @Test void issuerAndScopesRoundTripWithoutExposingClientCredentials() {
        String issuer="https://id.example.test/login/oauth";
        var draft=new ManagedMcpGateway.Draft(id,"Sample","example",null,null,"http","https://mcp.example.test/",
            "oauth2",null,null,List.of("offline_access"),issuer,issuer+"/authorize","",List.of("whoami"));
        var body=draft.body();
        assertEquals(issuer,body.get("issuer"));
        assertEquals(issuer+"/authorize",body.get("authorization_url"));
        assertTrue(NativeProtocolJson.write(body).contains("\"token_url\":null"));
        assertEquals(Map.of("scopes",List.of("offline_access")),body.get("credentials"));
        body.put("credentials",Map.of("scopes",List.of("offline_access"),"client_secret","private-value",
            "client_id","hidden-client","other","hidden-field"));
        var http=mock(LiteLlmAdminAdapter.class);
        when(http.exchange("GET","/v1/mcp/server",null)).thenReturn(new LiteLlmAdminAdapter.Response(200,
            NativeProtocolJson.write(List.of(body)).getBytes(StandardCharsets.UTF_8)));
        var cfg=new ManagedMcpGateway(http).configurations().get(id);
        assertEquals(issuer,cfg.issuer());
        assertEquals(List.of("offline_access"),cfg.scopes());
        assertFalse(NativeProtocolJson.write(cfg).contains("credentials"));
        assertFalse(NativeProtocolJson.write(cfg).contains("private-value"));
        assertFalse(NativeProtocolJson.write(cfg).contains("hidden-"));
    }

    @Test void externalServerStaysVisibleWithoutEchoingCredentialsInAddresses() {
        var http=mock(LiteLlmAdminAdapter.class);
        var row=Map.of("server_id",id,"alias","external","url","https://user:private@mcp.example.org/",
            "authorization_url","https://id.example.org/login?key=private",
            "mcp_info",Map.of("daswork_icon","https://mcp.example.org/icon?token=private","daswork_display_name",42));
        when(http.exchange("GET","/v1/mcp/server",null)).thenReturn(new LiteLlmAdminAdapter.Response(200,
            NativeProtocolJson.write(List.of(row)).getBytes(StandardCharsets.UTF_8)));
        var config=new ManagedMcpGateway(http).configurations().get(id);
        assertEquals("external",config.alias());
        assertNull(config.url());
        assertNull(config.authorizationUrl());
        assertFalse(NativeProtocolJson.write(config).contains("private"));
    }

    @Test void onlyRemoteHttpsAndExplicitCredentialFieldsAreAccepted() {
        var draft=new ManagedMcpGateway.Draft(null,"Sample","example",null,null,"openapi","https://example.test/api.json",
            "oauth2","client-secret","client",List.of("read"),null,null,null,List.of("whoami"));
        var body=draft.body();
        assertEquals("example",body.get("server_name"));
        assertEquals("https://example.test/api.json",body.get("spec_path"));
        assertFalse(body.containsKey("url"));
        assertFalse(body.containsKey("issuer"));
        assertFalse(body.containsKey("token_url"));
        assertEquals(false,body.get("allow_all_keys"));
        assertFalse(draft.toString().contains("client-secret"));
        for (String url:List.of("http://localhost","file:///etc/passwd","https://user:secret@example.org/x",
            "https://127.0.0.1/x","https://example.org/?token=unsafe"))
            assertThrows(EnterpriseException.class,()->ManagedMcpGateway.https(url));
    }
}
