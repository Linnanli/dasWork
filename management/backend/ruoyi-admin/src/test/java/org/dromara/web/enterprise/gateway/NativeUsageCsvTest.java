package org.dromara.web.enterprise.gateway;

import org.dromara.web.enterprise.EnterpriseException;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class NativeUsageCsvTest {
    @Test void formulaPrefixesCannotEscapeQuotedCsvCells(){
        for(String value:new String[]{"=1+1","+SUM(1,2)","-1+2","@SUM(1,2)","   =HYPERLINK(\"bad\")","\t=1","\r=1","\n=1","\ufeff=1","\ufeff \ufeff=1","\u0000=1"})
            assertTrue(NativeUsageCsv.cell(value).startsWith("\"'"),value);
        assertEquals("\"9007199254740993\"",NativeUsageCsv.cell("9007199254740993"));
        assertEquals("\"a,\"\"b\"\"\r\nc\"",NativeUsageCsv.cell("a,\"b\"\r\nc"));
    }
    @Test void rowCeilingRejectsRatherThanTruncates(){
        assertDoesNotThrow(()->NativeUsageCsv.requireRows(10000));
        assertEquals("USAGE_EXPORT_LIMIT",assertThrows(EnterpriseException.class,()->NativeUsageCsv.requireRows(10001)).code());
    }
}
