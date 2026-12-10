package org.dromara.web.enterprise.integration;

import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;

/** Content fingerprints shared by native credentials and retained historical contracts. */
public final class AiContentHash {
    private AiContentHash() { }

    public static String sha256(byte[] bytes) {
        try {return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(bytes));}
        catch(NoSuchAlgorithmException failure){throw new IllegalStateException(failure);}
    }
}
