package org.dromara.web.enterprise;

import java.util.Map;

/** A safe business error; messages and details must never contain credentials. */
public class EnterpriseException extends RuntimeException {
    private final String code;
    private final int status;
    private final Map<String, Object> details;

    public EnterpriseException(String code, String message) {
        this(code, 400, message);
    }

    public EnterpriseException(String code, String message, int status) {
        this(code, status, message);
    }

    public EnterpriseException(String code, int status, String message) {
        this(code, status, message, Map.of());
    }

    public EnterpriseException(String code, int status, String message, Map<String, Object> details) {
        super(message);
        this.code = code;
        this.status = status;
        this.details = Map.copyOf(details);
    }

    public String code() { return code; }
    public int status() { return status; }
    public Map<String, Object> details() { return details; }
}
