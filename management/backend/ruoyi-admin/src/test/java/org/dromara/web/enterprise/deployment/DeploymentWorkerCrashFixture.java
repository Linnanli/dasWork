package org.dromara.web.enterprise.deployment;

import java.nio.file.*;
import java.nio.file.attribute.PosixFilePermissions;

/** Child JVM pauses after durable NODE or PROXY evidence and before D04/D05. The parent kills this process through the actual OS boundary. */
public final class DeploymentWorkerCrashFixture {
    private DeploymentWorkerCrashFixture(){ }
    public static void main(String[] arguments) {
        var worker=new DeploymentCoordinatorWorker(Path.of(arguments[0]));
        worker.runOnce(phase-> {
            if(!phase.equals(arguments.length>2?arguments[2]:"NODE_EVIDENCE_PERSISTED")) return;
            try {
                Files.writeString(Path.of(arguments[1]),"EVIDENCE_PERSISTED",StandardOpenOption.CREATE_NEW);
                Files.setPosixFilePermissions(Path.of(arguments[1]),PosixFilePermissions.fromString("rw-------"));
                while(true) Thread.sleep(1000);
            }catch(Exception failure){throw new IllegalStateException("Isolated process crash fixture failed");}
        });
    }
}
