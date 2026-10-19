package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.integration.AiJson;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.json.JsonMapper;
import java.nio.ByteBuffer;
import java.nio.charset.*;

/** Native protocol values retain numeric types and decimal precision, independently of public browser presentation. */
public final class NativeProtocolJson {
    private static final AiJson JSON=new AiJson(JsonMapper.builder().enable(DeserializationFeature.USE_BIG_DECIMAL_FOR_FLOATS).build());
    private NativeProtocolJson(){ }
    public static String write(Object value){return JSON.write(value);}
    public static <T> T read(String text,Class<T> type){return JSON.read(text,type);}
    static Object read(byte[] body){
        try {
            var decoder=StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT);
            return read(decoder.decode(ByteBuffer.wrap(body)).toString(),Object.class);
        }catch(CharacterCodingException invalid){throw AiJson.invalid();}
    }
}
