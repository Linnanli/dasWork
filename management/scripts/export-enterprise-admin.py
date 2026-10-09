#!/usr/bin/env python3
"""Export the recovery jar from an explicit enterprise image or deployed backend."""
import argparse
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import uuid
import zipfile


ROOT = Path(__file__).resolve().parent.parent
MAIN_CLASS = "org.dromara.DromaraApplication"
RECOVERY_CLASS = "BOOT-INF/classes/org/dromara/web/enterprise/EnterpriseRecoveryCli.class"
INTERCEPTOR = "org/dromara/common/web/interceptor/PlusWebInvokeTimeInterceptor.class"
SECURITY_CLASSES = (
    "org/dromara/common/security/config/SecurityConfig.class",
    "org/dromara/common/security/handler/AllUrlHandler.class",
)


def class_digest(classes):
    digest = hashlib.sha256()
    for name, value in sorted(classes.items()):
        digest.update((name + "\0" + value + "\n").encode())
    return digest.hexdigest()


def fail(message):
    raise SystemExit(message)


def docker(*args):
    result = subprocess.run(["docker", *args], capture_output=True, text=True)
    if result.returncode:
        fail("Docker operation failed; check the explicit enterprise target and local Docker access.")
    return result.stdout.strip()


def is_enterprise_image(reference):
    return bool(re.fullmatch(r"(?:[A-Za-z0-9._:-]+/)*dascowork-enterprise-backend"
                             r"(?::[A-Za-z0-9_.-]+|@sha256:[0-9a-f]{64})?", reference))


def jar_identity(path):
    with zipfile.ZipFile(path) as jar:
        # The manifest permits wrapped values; unfold only continuation lines.
        manifest = jar.read("META-INF/MANIFEST.MF").decode().replace("\r\n", "\n").replace("\n ", "")
        fields = dict(line.split(": ", 1) for line in manifest.splitlines() if ": " in line)
        if fields.get("Start-Class") != MAIN_CLASS or fields.get("Main-Class") != "org.springframework.boot.loader.launch.JarLauncher":
            fail("Unexpected enterprise jar main class or manifest.")
        for name in (RECOVERY_CLASS, "org/springframework/boot/loader/launch/PropertiesLauncher.class"):
            if name not in jar.namelist():
                fail("The recovery entry point or PropertiesLauncher is missing from this jar.")
        classes = {name: hashlib.sha256(jar.read(name)).hexdigest() for name in jar.namelist()
                   if name.startswith("BOOT-INF/classes/org/dromara/web/enterprise/") and name.endswith(".class")}
        if not classes:
            fail("Enterprise classes are missing.")
        libraries = [name for name in jar.namelist() if name.startswith("BOOT-INF/lib/ruoyi-common-web-") and name.endswith(".jar")]
        if len(libraries) != 1:
            fail("Expected exactly one common-web library.")
        with zipfile.ZipFile(io.BytesIO(jar.read(libraries[0]))) as library:
            classes[INTERCEPTOR] = hashlib.sha256(library.read(INTERCEPTOR)).hexdigest()
        security_libraries = [name for name in jar.namelist() if name.startswith("BOOT-INF/lib/ruoyi-common-security-") and name.endswith(".jar")]
        if len(security_libraries) != 1:
            fail("Expected exactly one common-security library.")
        with zipfile.ZipFile(io.BytesIO(jar.read(security_libraries[0]))) as library:
            security = {name: hashlib.sha256(library.read(name)).hexdigest() for name in SECURITY_CLASSES}
        return {"mainClass": MAIN_CLASS, "recoveryClass": RECOVERY_CLASS,
                "applicationMainClassSha256": hashlib.sha256(jar.read("BOOT-INF/classes/org/dromara/DromaraApplication.class")).hexdigest(),
                "enterpriseAndInterceptorClassSha256": class_digest(classes), "classCount": len(classes),
                "securityWebConfigurationClassSha256": class_digest(security),
                "securityWebConfigurationClasses": security}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--image", help="Explicit dascowork-enterprise-backend image reference.")
    group.add_argument("--container", default=None, help="Deployed enterprise backend container (default: dascowork-enterprise-backend-1).")
    parser.add_argument("--identity-file", type=Path, default=ROOT / "releases/recovery-identity.json",
                        help="Trusted release identity produced after verify and the source image build.")
    args = parser.parse_args()
    os.umask(0o077)
    try:
        expected = json.loads(args.identity_file.read_text())
    except (OSError, ValueError):
        fail("Trusted release identity file is missing or invalid.")
    required = ("enterpriseAndInterceptorClassSha256", "applicationMainClassSha256", "securityWebConfigurationClassSha256")
    if any(not re.fullmatch(r"[0-9a-f]{64}", expected.get(key, "")) for key in required):
        fail("Trusted release identity lacks verified class fingerprints.")
    temporary_container = None
    if args.image:
        if not is_enterprise_image(args.image):
            fail("Only an explicit enterprise backend image can be exported; template images are rejected.")
        image_id = docker("image", "inspect", args.image, "--format", "{{.Id}}")
        temporary_container = "dascowork-enterprise-export-" + uuid.uuid4().hex
        container = docker("create", "--name", temporary_container, "--network", "none", args.image)
        source = {"type": "IMAGE", "reference": args.image, "imageId": image_id}
    else:
        container = args.container or "dascowork-enterprise-backend-1"
        inspected = json.loads(docker("container", "inspect", container))[0]
        labels = inspected.get("Config", {}).get("Labels", {}) or {}
        reference = inspected.get("Config", {}).get("Image", "")
        if not is_enterprise_image(reference) or labels.get("com.docker.compose.project") != "dascowork-enterprise" or labels.get("com.docker.compose.service") != "backend":
            fail("Container is not the explicit enterprise Compose backend; no jar was exported.")
        source = {"type": "CONTAINER", "reference": container, "imageReference": reference,
                  "imageId": inspected.get("Image"), "containerId": inspected.get("Id")}

    try:
        with tempfile.TemporaryDirectory(prefix="dascowork-enterprise-export-") as directory:
            candidate = Path(directory) / "enterprise-admin.jar"
            docker("cp", container + ":/app/app.jar", str(candidate))
            try:
                identity = jar_identity(candidate)
            except (KeyError, ValueError, zipfile.BadZipFile):
                fail("Invalid enterprise jar structure.")
            if any(identity[key] != expected[key] for key in required):
                fail("Exported jar classes do not match the trusted verified release identity.")
            checksum = hashlib.sha256(candidate.read_bytes()).hexdigest()
            destination = ROOT / "scripts/enterprise-admin.jar"
            if destination.is_symlink():
                fail("Recovery jar destination must not be a symlink.")
            # Use the destination filesystem for the final atomic replacement.
            fd, staging_name = tempfile.mkstemp(prefix=".enterprise-admin-", dir=destination.parent)
            try:
                with os.fdopen(fd, "wb") as staging:
                    staging.write(candidate.read_bytes())
                os.replace(staging_name, destination)
            finally:
                if os.path.exists(staging_name):
                    os.unlink(staging_name)
            destination.chmod(0o600)
            result = {"source": source, "jarSha256": checksum, **identity}
            for suffix, contents in ((".sha256", checksum + "  enterprise-admin.jar\n"),
                                     (".identity.json", json.dumps(result, indent=2) + "\n")):
                output = Path(str(destination) + suffix)
                if output.is_symlink():
                    fail("Recovery identity output must not be a symlink.")
                output.write_text(contents)
                output.chmod(0o600)
            print(json.dumps(result))
    finally:
        if temporary_container:
            docker("rm", temporary_container)


if __name__ == "__main__":
    main()
