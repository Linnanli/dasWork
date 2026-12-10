package org.dromara.web.enterprise.credential;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.dromara.web.enterprise.credential.NativeSecretContentHmac.*;
import static org.junit.jupiter.api.Assertions.*;

class NativeSecretContentHmacTest {
    private static final String ORIGIN="11111111-1111-4111-8111-111111111111",OPERATION="22222222-2222-4222-8222-222222222222",PREVIEW="33333333-3333-4333-8333-333333333333";
    private static final byte[] KEY=new byte[32];static {for(int i=0;i<KEY.length;i++)KEY[i]=(byte)i;}
    private static final String ENTRIES="v1:"+Base64.getEncoder().encodeToString(KEY);
    private static Intent intent(){return new Intent(1,101,ORIGIN,OPERATION,42,7,6L,"9",PREVIEW,List.of(new FieldPlan("apiKey",Action.REPLACE)));}
    private static Input input(String value){return new Input(Map.of("apiKey",value.toCharArray()));}
    @Test void independentBinaryGoldenVectorPreservesExactUtf8AndWhitespace(){
        var proof=new NativeSecretContentHmac("v1",ENTRIES);
        try(var original=input("  密钥é  ");var trimmed=input("密钥é");var decomposed=input("  密钥e\u0301  ")){
            Stamp stamp=proof.create(intent(),original);assertEquals("199a5efb062ea405d9c5e4291e7e2513b57e27955aba61d35cc9f14b05d1f701",stamp.hash());proof.verify(intent(),original,stamp);
            assertEquals(409,assertThrows(EnterpriseException.class,()->proof.verify(intent(),trimmed,stamp)).status());
            assertEquals(409,assertThrows(EnterpriseException.class,()->proof.verify(intent(),decomposed,stamp)).status());
            assertFalse(stamp.toString().contains(stamp.hash()));assertFalse(original.toString().contains("密钥"));
        }
    }
    @Test void historicalKeyRemainsVerifiableAfterRotationWithoutChangingTheOriginalStamp(){
        var originalProof=new NativeSecretContentHmac("v1",ENTRIES);String next="v2:"+Base64.getEncoder().encodeToString(new byte[32]);
        try(var value=input("exact-secret")){
            var original=originalProof.create(intent(),value);var rotated=new NativeSecretContentHmac("v2",ENTRIES+","+next);
            rotated.verify(intent(),value,original);assertNotEquals(original.hash(),rotated.create(intent(),value).hash());
            new NativeSecretContentHmac("",ENTRIES).verify(intent(),value,original);
            assertEquals(503,assertThrows(EnterpriseException.class,()->new NativeSecretContentHmac("v2",next).verify(intent(),value,original)).status());
            assertEquals(503,assertThrows(EnterpriseException.class,()->new NativeSecretContentHmac("v1",ENTRIES+",broken").verify(intent(),value,original)).status());
        }
    }
    @Test void everyOriginalIntentIdentityAndActionIsBound(){
        var proof=new NativeSecretContentHmac("v1",ENTRIES);
        var variants=List.of(
            new Intent(1,102,ORIGIN,OPERATION,42,7,6L,"9",PREVIEW,intent().fields()),
            new Intent(1,101,UUID.randomUUID().toString(),OPERATION,42,7,6L,"9",PREVIEW,intent().fields()),
            new Intent(1,101,ORIGIN,UUID.randomUUID().toString(),42,7,6L,"9",PREVIEW,intent().fields()),
            new Intent(1,101,ORIGIN,OPERATION,43,7,6L,"9",PREVIEW,intent().fields()),
            new Intent(1,101,ORIGIN,OPERATION,42,8,6L,"9",PREVIEW,intent().fields()),
            new Intent(1,101,ORIGIN,OPERATION,42,7,null,"9",PREVIEW,intent().fields()),
            new Intent(1,101,ORIGIN,OPERATION,42,7,6L,"10",PREVIEW,intent().fields()),
            new Intent(1,101,ORIGIN,OPERATION,42,7,6L,"9",UUID.randomUUID().toString(),intent().fields()),
            new Intent(1,101,ORIGIN,OPERATION,42,7,6L,"9",PREVIEW,List.of(new FieldPlan("apiKey",Action.REPLACE),new FieldPlan("header",Action.KEEP))));
        try(var value=input("exact-secret")){var stamp=proof.create(intent(),value);for(var other:variants)assertEquals(409,assertThrows(EnterpriseException.class,()->proof.verify(other,value,stamp)).status());}
    }
    @Test void fieldOrderIsCanonicalButLengthBoundariesAndMissingValuesCannotCollide(){
        var proof=new NativeSecretContentHmac("v1",ENTRIES);var a=new FieldPlan("apiKey",Action.REPLACE);var b=new FieldPlan("header",Action.REPLACE);
        var first=new Intent(1,101,ORIGIN,OPERATION,42,7,6L,"9",PREVIEW,List.of(a,b));var reordered=new Intent(1,101,ORIGIN,OPERATION,42,7,6L,"9",PREVIEW,List.of(b,a));
        try(var value=new Input(Map.of("apiKey","a".toCharArray(),"header","bc".toCharArray()));var moved=new Input(Map.of("apiKey","ab".toCharArray(),"header","c".toCharArray()));var missing=input("a")){
            var stamp=proof.create(first,value);proof.verify(reordered,value,stamp);
            assertEquals(409,assertThrows(EnterpriseException.class,()->proof.verify(first,moved,stamp)).status());
            assertEquals(400,assertThrows(EnterpriseException.class,()->proof.verify(first,missing,stamp)).status());
        }
    }
    @Test void disposableCopiesAreClearedOnExceptionAndClosedInputCannotBeReused(){
        char[] caller="exact-secret".toCharArray();var input=new Input(Map.of("apiKey",caller));var seen=new AtomicReference<char[]>();
        assertThrows(IllegalStateException.class,()->input.useValue("apiKey",value->{seen.set(value);assertArrayEquals(caller,value);throw new IllegalStateException();}));
        assertArrayEquals(new char[caller.length],seen.get());assertEquals("exact-secret",new String(caller));input.close();
        assertThrows(EnterpriseException.class,()->input.useValue("apiKey",value->fail()));
        assertThrows(EnterpriseException.class,()->new NativeSecretContentHmac("v1",ENTRIES).create(intent(),input));Arrays.fill(caller,'\0');
    }
    @Test void malformedUtf8AndEmptyReplacementAreRejectedBeforeAProofExists(){
        assertThrows(EnterpriseException.class,()->input(""));try(var invalid=new Input(Map.of("apiKey",new char[]{'\uD800'}))){
            assertEquals(400,assertThrows(EnterpriseException.class,()->new NativeSecretContentHmac("v1",ENTRIES).create(intent(),invalid)).status());
        }
    }
}
