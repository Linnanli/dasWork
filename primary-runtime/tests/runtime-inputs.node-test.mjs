import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";

import {
  artifactsForTarget,
  assertRuntimeInputsManifest,
  isObservedBuilderImageIdentity,
  isRuntimeInputPath,
  libreOfficePublisherManifestPath,
  libreOfficeSourceReportPath,
  readRuntimeToolchainsLock,
  validateRuntimeToolchainsLock,
  verifyCodexLibreOfficeManifest,
  verifyLibreOfficeSourceReport,
  writeRuntimeInputsManifest,
} from "../scripts/runtime-inputs.mjs";
import { currentRuntimeTarget } from "../scripts/runtime-target.mjs";
import { readRuntimeSourcesLock, sha256 } from "../scripts/source-lock.mjs";

const sourceLockPath = resolve(
  import.meta.dirname,
  "../runtime-sources.lock.json",
);
const toolchainsLockPath = resolve(
  import.meta.dirname,
  "../runtime-toolchains.lock.json",
);
const executeFile = promisify(execFile);
const fetchScript = resolve(
  import.meta.dirname,
  "../scripts/fetch-runtime-sources.mjs",
);
const materializeScript = resolve(
  import.meta.dirname,
  "../scripts/materialize-runtime-inputs.mjs",
);
const verifyInputsScript = resolve(
  import.meta.dirname,
  "../scripts/verify-runtime-inputs.mjs",
);
const verifyPlatformScript = resolve(
  import.meta.dirname,
  "../scripts/verify-runtime-platform.mjs",
);
const repositoryAttributesPath = resolve(import.meta.dirname, "../../.gitattributes");

test("input manifest binds the immutable source/toolchain lock and every payload file", async () => {
  const fixture = await createInputFixture();
  try {
    const verified = await assertRuntimeInputsManifest(fixture);
    assert.equal(verified.manifest.target, fixture.target);
    assert.equal(verified.manifest.builder.runner, fixture.runner);
    assert.ok(
      verified.files.some(
        (entry) => entry.path === "dependencies/node/bin/node",
      ),
    );

    await writeFile(join(fixture.inputRoot, "unbound.txt"), "not allowed\n");
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /files differ from the verified manifest/u,
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("input manifest rejects runner drift, lock drift, and symbolic-link escape", async () => {
  const fixture = await createInputFixture();
  try {
    const manifestPath = join(
      fixture.inputRoot,
      "runtime-inputs.manifest.json",
    );
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    manifest.builder.runner = "wrong-runner";
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /source binding is invalid/u,
    );

    await createFixtureManifest(fixture);
    const rebuiltManifest = JSON.parse(await readFile(manifestPath, "utf8"));
    rebuiltManifest.builder.tools.reverse();
    await writeFile(
      manifestPath,
      `${JSON.stringify(rebuiltManifest, null, 2)}\n`,
    );
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /source binding is invalid/u,
    );

    await createFixtureManifest(fixture);
    const imageDriftManifest = JSON.parse(
      await readFile(manifestPath, "utf8"),
    );
    imageDriftManifest.builder.observedImage = "wrong-hosted-image";
    await writeFile(
      manifestPath,
      `${JSON.stringify(imageDriftManifest, null, 2)}\n`,
    );
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /does not bind this build/u,
    );

    await createFixtureManifest(fixture);
    await symlink(
      "node",
      join(fixture.inputRoot, "dependencies/node/bin/node-link"),
    );
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /symbolic link/u,
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("hosted image revisions are recorded without pinning a rolling runner", async () => {
  const fixture = await createInputFixture();
  try {
    const manifestPath = join(fixture.inputRoot, "runtime-inputs.manifest.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const differentRevision = `${manifest.builder.identity}:20261004.123.1`;
    manifest.builder.observedImage = differentRevision;
    manifest.builder.observedImageSha256 = sha256(differentRevision);
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    await assertRuntimeInputsManifest(fixture);
    await assert.rejects(
      () =>
        assertRuntimeInputsManifest({
          ...fixture,
          expectedObservedBuilderImage: `${manifest.builder.identity}:20260920.314.1`,
        }),
      /source binding is invalid/u,
    );

    manifest.builder.observedImage = "github-hosted:wrong-runner:20261004.123.1";
    manifest.builder.observedImageSha256 = sha256(manifest.builder.observedImage);
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /source binding is invalid/u,
    );

    manifest.builder.observedImage = `${manifest.builder.identity}:latest`;
    manifest.builder.observedImageSha256 = sha256(manifest.builder.observedImage);
    await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    await assert.rejects(
      () => assertRuntimeInputsManifest(fixture),
      /source binding is invalid/u,
    );
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("toolchain lock rejects mutable, incomplete target recipes", async () => {
  const lock = await readRuntimeToolchainsLock(toolchainsLockPath);
  const target = currentRuntimeTarget();
  const badUrl = structuredClone(lock);
  badUrl.targets[target].node.url =
    "https://nodejs.org/dist/latest/node.tar.gz";
  assert.throws(() => validateRuntimeToolchainsLock(badUrl), /invalid/u);

  const missingRecipe = structuredClone(lock);
  missingRecipe.targets[target].nativeRecipes = [];
  assert.throws(() => validateRuntimeToolchainsLock(missingRecipe), /invalid/u);

  const missingBuilder = structuredClone(lock);
  delete missingBuilder.targets[target].builder;
  assert.throws(() => validateRuntimeToolchainsLock(missingBuilder), /invalid/u);

  const mutableBuilderImage = structuredClone(lock);
  mutableBuilderImage.targets[target].builder.image = { version: "latest" };
  assert.throws(
    () => validateRuntimeToolchainsLock(mutableBuilderImage),
    /invalid/u,
  );

  const mismatchedBuilderIdentity = structuredClone(lock);
  mismatchedBuilderIdentity.targets[target].builder.identity =
    "github-hosted:other-runner";
  assert.throws(
    () => validateRuntimeToolchainsLock(mismatchedBuilderIdentity),
    /invalid/u,
  );

  assert.equal(
    isObservedBuilderImageIdentity(
      lock.targets[target].builder,
      `${lock.targets[target].builder.identity}:20261004.123.1`,
    ),
    true,
  );
  assert.equal(
    isObservedBuilderImageIdentity(
      lock.targets[target].builder,
      `${lock.targets[target].builder.identity}:latest`,
    ),
    false,
  );

  const missingClosure = structuredClone(lock);
  delete missingClosure.targets[target].nativeRecipes[0].closure;
  assert.throws(() => validateRuntimeToolchainsLock(missingClosure), /invalid/u);

  const incompleteClosure = structuredClone(lock);
  incompleteClosure.targets[target].nativeRecipes[0].outputs = [
    {
      kind: "file",
      source: "instdir/program/soffice",
      destination: "dependencies/native/bin/soffice",
      mode: "0755",
    },
  ];
  assert.throws(
    () => validateRuntimeToolchainsLock(incompleteClosure),
    /invalid/u,
  );

  const unresolvedNativeDependency = structuredClone(lock);
  unresolvedNativeDependency.targets[target].nativeRecipes.find(
    (recipe) => recipe.name === "poppler",
  ).nativeDependencies = ["not-in-the-lock"];
  assert.throws(
    () => validateRuntimeToolchainsLock(unresolvedNativeDependency), /invalid/u,
  );
});

test("LibreOffice recipes use locked target-native materialization", async () => {
  const [toolchainsLock, sourceLock] = await Promise.all([
    readRuntimeToolchainsLock(toolchainsLockPath),
    readRuntimeSourcesLock(sourceLockPath),
  ]);
  for (const [target, toolchain] of Object.entries(toolchainsLock.targets)) {
    const recipe = toolchain.nativeRecipes.find((candidate) => candidate.name === "libreoffice");
    assert.equal(recipe?.materialization, "prebuilt");
    assert.deepEqual(recipe?.commands, []);
    assert.deepEqual(recipe?.environment, {});
    const artifact = artifactsForTarget({ sourceLock, toolchainsLock, target })
      .find((candidate) => candidate.name === recipe.sourceComponent);
    if (target === "win32-x64") {
      assert.equal(recipe.sourceComponent, "libreoffice-windows-x64");
      assert.equal(artifact.archiveFormat, "msi");
      assert.equal(recipe.sourceDirectory, ".");
      assert.ok(toolchain.builder.tools.includes("msiexec"));
      assert.deepEqual(recipe.outputs, [
        { kind: "directory", source: ".", destination: "dependencies/native/libreoffice" },
      ]);
      continue;
    }
    assert.equal(recipe.sourceComponent, "libreoffice-" + target);
    assert.equal(artifact.archiveFormat, "tar.xz");
    assert.equal(artifact.version, target === "linux-x64" ? "26.8.0.0.alpha0-codex.1" : "25.2-headless-codex.1");
    assert.equal(new URL(artifact.url).hostname, "persistent.oaistatic.com");
    assert.equal(recipe.sourceDirectory, "codex-primary-runtime/dependencies/native/libreoffice-headless");
    assert.deepEqual(recipe.outputs, [
      { kind: "directory", source: "libreoffice", destination: "dependencies/native/libreoffice" },
      { kind: "file", source: "manifest.json", destination: libreOfficePublisherManifestPath },
    ]);
    assert.equal(recipe.closure.entrypoints[0], target === "linux-x64"
      ? "dependencies/native/libreoffice/program/soffice"
      : "dependencies/native/libreoffice/LibreOfficeDev.app/Contents/MacOS/soffice");
  }
});

test("Poppler source recipes use only locked zlib, Freetype, and libpng prefixes", async () => {
  const lock = await readRuntimeToolchainsLock(toolchainsLockPath);
  const disabledOptions = [
    "-DENABLE_NSS3=OFF",
    "-DENABLE_GPGME=OFF",
    "-DENABLE_LIBTIFF=OFF",
    "-DENABLE_BOOST=OFF",
    "-DENABLE_GLIB=OFF",
    "-DENABLE_GOBJECT_INTROSPECTION=OFF",
    "-DENABLE_QT5=OFF",
    "-DENABLE_QT6=OFF",
    "-DENABLE_LIBOPENJPEG=OFF",
    "-DENABLE_LIBJPEG=OFF",
    "-DENABLE_LCMS=OFF",
    "-DENABLE_LIBCURL=OFF",
    "-DENABLE_HARFBUZZ=OFF",
    "-DFONT_CONFIGURATION=generic",
  ];
  for (const [target, toolchain] of Object.entries(lock.targets)) {
    const zlib = toolchain.nativeRecipes.find(
      (candidate) => candidate.name === "zlib",
    );
    const freetype = toolchain.nativeRecipes.find(
      (candidate) => candidate.name === "freetype",
    );
    const libpng = toolchain.nativeRecipes.find(
      (candidate) => candidate.name === "libpng",
    );
    const recipe = toolchain.nativeRecipes.find(
      (candidate) => candidate.name === "poppler",
    );
    assert.equal(zlib?.materialization, "source-build", target);
    assert.equal(zlib?.sourceComponent, "zlib", target);
    assert.ok(
      zlib?.commands[0]?.includes("-DZLIB_BUILD_EXAMPLES=OFF"),
      `${target}: zlib examples must remain disabled`,
    );
    assert.equal(freetype?.materialization, "source-build", target);
    assert.equal(freetype?.sourceComponent, "freetype", target);
    for (const option of [
      "-DBUILD_SHARED_LIBS=OFF",
      "-DFT_DISABLE_ZLIB=TRUE",
      "-DFT_DISABLE_BZIP2=TRUE",
      "-DFT_DISABLE_PNG=TRUE",
      "-DFT_DISABLE_HARFBUZZ=TRUE",
      "-DFT_DISABLE_BROTLI=TRUE",
    ]) {
      assert.ok(freetype?.commands[0]?.includes(option), `${target}: ${option}`);
    }
    assert.equal(libpng?.materialization, "source-build", target);
    assert.equal(libpng?.sourceComponent, "libpng", target);
    assert.deepEqual(libpng?.nativeDependencies, ["zlib"], target);
    for (const option of [
      "-DPNG_SHARED=OFF",
      "-DPNG_STATIC=ON",
      "-DPNG_TESTS=OFF",
      "-DPNG_TOOLS=OFF",
    ]) {
      assert.ok(libpng?.commands[0]?.includes(option), `${target}: ${option}`);
    }
    assert.equal(recipe?.materialization, "source-build", target);
    assert.deepEqual(recipe?.nativeDependencies, ["zlib", "freetype", "libpng"], target);
    assert.ok(
      recipe?.commands[0]?.includes("-DZLIB_USE_STATIC_LIBS=TRUE"),
      `${target}: zlib must be linked from the locked static prefix`,
    );
    assert.ok(
      recipe?.commands[0]?.includes("-DENABLE_LIBPNG=ON"),
      `${target}: PNG output must be backed by the locked libpng prefix`,
    );
    for (const option of disabledOptions) {
      assert.ok(recipe?.toolchain.flags?.includes(option), `${target}: ${option}`);
      assert.ok(recipe?.commands[0]?.includes(option), `${target}: ${option}`);
    }
  }
});

test("Windows native source recipes explicitly produce release binaries", async () => {
  const lock = await readRuntimeToolchainsLock(toolchainsLockPath);
  const recipes = lock.targets["win32-x64"].nativeRecipes.filter(
    (recipe) => recipe.materialization === "source-build",
  );

  assert.equal(recipes.length, 4);
  for (const recipe of recipes) {
    assert.ok(
      recipe.toolchain.flags.includes("-DCMAKE_BUILD_TYPE=Release"),
      `${recipe.name}: toolchain receipt must bind release mode`,
    );
    assert.ok(
      recipe.commands[0].includes("-DCMAKE_BUILD_TYPE=Release"),
      `${recipe.name}: CMake configure command must not select debug CRT`,
    );
    assert.ok(
      recipe.toolchain.flags.includes("-DCMAKE_POLICY_DEFAULT_CMP0091=NEW"),
      `${recipe.name}: toolchain receipt must enable MSVC runtime selection policy`,
    );
    assert.ok(
      recipe.commands[0].includes("-DCMAKE_POLICY_DEFAULT_CMP0091=NEW"),
      `${recipe.name}: CMake configure command must enable MSVC runtime selection policy`,
    );
    assert.ok(
      recipe.toolchain.flags.includes("-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded"),
      `${recipe.name}: toolchain receipt must bind static MSVC runtime`,
    );
    assert.ok(
      recipe.commands[0].includes("-DCMAKE_MSVC_RUNTIME_LIBRARY=MultiThreaded"),
      `${recipe.name}: CMake configure command must avoid importing host MSVC runtime DLLs`,
    );
  }
});

test("native source dependency prefixes are injected only into CMake configure commands", async () => {
  const source = await readFile(materializeScript, "utf8");

  assert.match(source, /DASWORK_PRIMARY_RUNTIME_MATERIALIZE_COMMAND_TIMEOUT_MS/u);
  assert.match(source, /\[primary-runtime:materialize\] start \$\{label\}/u);
  assert.match(source, /if \(code === 0 && !timedOut\)/u);
  assert.match(source, /timed out after \$\{timeoutMs\}ms/u);
  assert.match(source, /resolveNativeDependencyPrefixes/u);
  assert.match(source, /addLockedNativeDependencyPrefixes/u);
  assert.match(source, /-DCMAKE_FIND_USE_CMAKE_SYSTEM_PATH=FALSE/u);
  assert.match(source, /-DCMAKE_FIND_FRAMEWORK=NEVER/u);
  assert.match(source, /run\(resolveLockedBuilderCommand\(file\), commandArgs/u);
  assert.doesNotMatch(source, /(?:apt-get|brew)\s+(?:install|update)/u);
});

test("native dependency closure validates executable entrypoints without accepting host dependencies", async () => {
  const source = await readFile(verifyInputsScript, "utf8");

  assert.match(source, /dependency\.startsWith\("\/lib\/"\) \|\|\s+dependency\.startsWith\("\/lib64\/"\)/u);
  assert.match(source, /if \(header\.length < 4\) return false;/u);
  assert.match(source, /const nativeClosureEntrypoints = \[/u);
  assert.match(source, /entrypoints: nativeClosureEntrypoints/u);
  assert.match(source, /basename\(dependency\) === basename\(object\)/u);
});

test("Windows MSI extraction is locked and does not restore the rejected MSYS source-build path", async () => {
  const source = await readFile(materializeScript, "utf8");

  assert.match(
    source,
    /target === "win32-x64" && command === "msiexec"[\s\S]*?System32", "msiexec\.exe"/u,
  );
  assert.match(
    source,
    /if \(archiveFormat === "msi"\)[\s\S]*?extractWindowsMsi/u,
  );
  assert.match(source, /\["\/a", archive, "\/qn", `TARGETDIR=\$\{output\}`\]/u);
  assert.match(source, /LibreOffice MSI administrative extraction/u);
  assert.match(source, /DASWORK_PRIMARY_RUNTIME_MATERIALIZE_MSI_TIMEOUT_MS/u);
  assert.match(source, /timeoutMs: msiExtractionTimeoutMs/u);
  assert.match(source, /Windows MSI extraction root entries/u);
  assert.match(
    source,
    /if \(command === "msiexec"\)[\s\S]*?await lstat\(executable\)[\s\S]*?metadata\.isFile\(\)[\s\S]*?await readFile\(executable\)[\s\S]*?versionSha256: sha256\(contents\)/u,
  );
  assert.doesNotMatch(source, /command === "msiexec"[\s\S]{0,120}\["\/\?"\]/u);
  assert.doesNotMatch(source, /DASWORK_PRIMARY_RUNTIME_MSYS_ROOT|MSYSTEM/u);
});

test("macOS DMG extraction is temporary and produces only the locked application payload", async () => {
  const source = await readFile(materializeScript, "utf8");

  assert.match(
    source,
    /if \(archiveFormat === "dmg"\)[\s\S]*?extractMacosDmg/u,
  );
  assert.match(
    source,
    /target\.startsWith\("darwin"\)[\s\S]*?DMG Runtime inputs/u,
  );
  assert.match(
    source,
    /\["attach", "-readonly", "-nobrowse", "-noverify", "-mountpoint", mountpoint, archive\]/u,
  );
  assert.match(source, /safeChild\(mountpoint, "LibreOffice\.app"\)/u);
  assert.match(source, /clearMacosQuarantine\(join\(output, "LibreOffice\.app"\)\)/u);
  assert.match(source, /xattr", \["-dr", "com\.apple\.quarantine", application\]/u);
  assert.doesNotMatch(source, /codesign/u);
  assert.doesNotMatch(source, /ad-hoc-signature/u);
  assert.match(source, /\["detach", mountpoint, "-force"\]/u);
});

test("P1 Office smoke uses only Runtime-owned OfficeCLI without browser screenshots", async () => {
  const [materializerSource, verifierSource] = await Promise.all([
    readFile(materializeScript, "utf8"),
    readFile(verifyInputsScript, "utf8"),
  ]);

  assert.match(materializerSource, /async function materializeOfficeCli/u);
  assert.match(materializerSource, /prebuilt-binary/u);
  assert.match(verifierSource, /officecli-version/u);
  assert.match(verifierSource, /createOfficeCliIsolationContext/u);
  assert.match(verifierSource, /probeOfficeCliIsolation/u);
  assert.match(verifierSource, /runOfficeCliIsolated/u);
  assert.match(verifierSource, /officeCliIsolationReceipt/u);
  assert.match(verifierSource, /officecli-create-\$\{kind\}-original/u);
  assert.match(verifierSource, /officeCliFixtureRoot/u);
  assert.match(verifierSource, /complex-existing\.docx/u);
  assert.match(verifierSource, /complex-existing\.xlsx/u);
  assert.match(verifierSource, /officecli-read-complex-docx-original/u);
  assert.match(verifierSource, /officecli-read-complex-xlsx-original/u);
  assert.match(verifierSource, /officecli-add-docx-paragraph-copy/u);
  assert.match(verifierSource, /officecli-add-xlsx-cell-copy/u);
  assert.match(verifierSource, /officecli-reread-xlsx-formula-copy/u);
  assert.match(verifierSource, /officecli-reread-xlsx-chart-copy/u);
  assert.match(verifierSource, /officecli-validate-pptx-copy/u);
  assert.match(verifierSource, /officecli-view-pptx-svg-copy/u);
  assert.match(verifierSource, /assertComplexDocxFixture/u);
  assert.match(verifierSource, /assertComplexXlsxFixture/u);
  assert.match(verifierSource, /readZipEntries/u);
  assert.match(verifierSource, /resolveInvocation/u);
  assert.match(verifierSource, /jsonSuccess: parsed\.success/u);
  assert.match(verifierSource, /warningCount: warnings\.length/u);
  assert.match(verifierSource, /expectedTextIncludes/u);
  assert.match(verifierSource, /OfficeCLI smoke modified original/u);
  assert.match(verifierSource, /OFFICECLI_SKIP_UPDATE: "1"/u);
  assert.match(verifierSource, /OFFICECLI_NO_AUTO_RESIDENT: "1"/u);
  assert.match(verifierSource, /PYTHONDONTWRITEBYTECODE: "1"/u);
  assert.doesNotMatch(verifierSource, /screenshot|presentation-plugin|build_deck_pptxgenjs/u);
});

test("P1 complex Office fixtures are checked in for copy-edit preservation smoke", async () => {
  const fixturesRoot = resolve(import.meta.dirname, "../fixtures/officecli");
  const [docx, xlsx] = await Promise.all([
    readFile(join(fixturesRoot, "complex-existing.docx")),
    readFile(join(fixturesRoot, "complex-existing.xlsx")),
  ]);

  assert.equal(docx.subarray(0, 2).toString("ascii"), "PK");
  assert.equal(xlsx.subarray(0, 2).toString("ascii"), "PK");
  assert.ok(docx.length > 1_000);
  assert.ok(xlsx.length > 1_000);
});

test("platform validation restores each archived input mode from its manifest", async () => {
  const source = await readFile(verifyPlatformScript, "utf8");

  assert.match(source, /const inputFileModes = inputFileModesFromManifest\(inputManifest, target\)/u);
  assert.match(source, /if \(!isRuntimeInputPath\(entry\.path, target\)\) continue/u);
  assert.match(source, /const mode = inputFileModes\.get\(entry\.path\)/u);
  for (const target of ["darwin-arm64", "darwin-x64"]) {
    assert.ok(isRuntimeInputPath(libreOfficeSourceReportPath, target));
    assert.ok(isRuntimeInputPath("dependencies/native/soffice", target));
    assert.ok(isRuntimeInputPath("fonts/example/font.ttf", target));
    assert.ok(!isRuntimeInputPath("provenance/extra.json", target));
  }
  assert.ok(!isRuntimeInputPath(libreOfficeSourceReportPath, "linux-x64"));
  assert.match(source, /await chmod\(path, mode\)/u);
  assert.match(source, /archive input \$\{entry\.path\} is not bound/u);
  assert.doesNotMatch(source, /function isExecutableEntry/u);
});

test("Codex LibreOffice provenance binds the locked target, distribution and executable", async () => {
  const fixture = await createInputFixture();
  const path = join(fixture.inputRoot, libreOfficePublisherManifestPath);
  const version = "25.2-headless-codex.1";
  const target = "darwin-arm64";
  const sofficeSha256 = sha256(Buffer.from("soffice"));
  const publisher = {
    name: "libreoffice-headless", version, targetArch: "arm64", targetPlatform: "darwin",
    sourceRef: "a".repeat(40), patchSha256: "b".repeat(64),
  };
  const options = { inputRoot: fixture.inputRoot, target, version, sofficeSha256 };
  try {
    await mkdir(resolve(path, ".."), { recursive: true });
    const bytes = Buffer.from(JSON.stringify(publisher));
    await writeFile(path, bytes);
    assert.deepEqual(await verifyCodexLibreOfficeManifest(options), {
      path: libreOfficePublisherManifestPath, sha256: sha256(bytes), version,
      sourceRef: publisher.sourceRef, patchSha256: publisher.patchSha256, sofficeSha256,
    });
    await assert.rejects(() => verifyCodexLibreOfficeManifest({ ...options, target: "darwin-x64" }), /differs from/u);
    await assert.rejects(() => verifyCodexLibreOfficeManifest({ ...options, version: "25.2-headless-codex.2" }), /differs from/u);
    await writeFile(path, JSON.stringify({ ...publisher, patchSha256: "unknown" }));
    await assert.rejects(() => verifyCodexLibreOfficeManifest(options), /differs from/u);
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("both macOS source reports return a bound relative path and payload digest", async () => {
  const { source } = JSON.parse(await readFile(new URL("../libreoffice-build.lock.json", import.meta.url)));
  const component = { name: "libreoffice-macos-source", source: source.url, sha256: source.sha256 };
  const sourceLock = { components: { native: [component] } };
  const fixture = await createInputFixture();
  const path = join(fixture.inputRoot, libreOfficeSourceReportPath);
  const sofficeSha256 = sha256(Buffer.from("bundled executable fixture"));
  try {
    await mkdir(join(fixture.inputRoot, "provenance"), { recursive: true });
    for (const target of ["darwin-arm64", "darwin-x64"]) {
      const report = Buffer.from(JSON.stringify({
        schemaVersion: "daswork-libreoffice-source-build.v1",
        target,
        source: { url: component.source, sha256: component.sha256 },
        configuration: { arguments: ["--without-dotnet"] },
        sofficeSha256,
      }));
      await writeFile(path, report);
      const options = { inputRoot: fixture.inputRoot, target, sourceLock, sofficeSha256 };
      assert.deepEqual(await verifyLibreOfficeSourceReport(options), {
        path: libreOfficeSourceReportPath,
        sha256: sha256(report),
        sofficeSha256,
      });
      await assert.rejects(
        () => verifyLibreOfficeSourceReport({ ...options, sofficeSha256: "0".repeat(64) }),
        /source build report differs from the payload or lock/u,
      );
    }
  } finally {
    await rm(fixture.root, { recursive: true, force: true });
  }
});

test("locked-source fetch streams Web response chunks without buffering an archive", async () => {
  const source = await readFile(fetchScript, "utf8");

  assert.match(source, /async function writeResponseBody/u);
  assert.match(source, /for await \(const chunk of body\)/u);
  assert.match(source, /await once\(output, "drain"\)/u);
  assert.match(source, /request as requestHttps/u);
  assert.match(source, /function requestLockedObject/u);
  assert.doesNotMatch(source, /\bfetch\(|Readable\.fromWeb|response\.arrayBuffer\(\)|await pipeline\(/u);
});

test("the source-lock-bound Runtime patch preserves its exact bytes on Windows checkouts", async () => {
  const attributes = await readFile(repositoryAttributesPath, "utf8");
  assert.match(
    attributes,
    /^primary-runtime\/patches\/\*\.patch -text whitespace=-blank-at-eol$/mu,
    "a Windows checkout must not rewrite the patch bytes bound by runtime-sources.lock.json",
  );
});

test("hash-bound Runtime metadata keeps LF bytes on Windows checkouts", async () => {
  const attributes = (await readFile(repositoryAttributesPath, "utf8")).split(/\r?\n/u);
  for (const filename of [
    "runtime-hard-limits.json",
    "runtime-sources.lock.json",
    "runtime-toolchains.lock.json",
  ]) {
    assert.ok(
      attributes.includes(`primary-runtime/${filename} text eol=lf`),
      `${filename} must retain the bytes bound by cross-target calibration evidence`,
    );
  }
});

test("the locked OfficeCLI release asset materializes as an unstripped binary", async () => {
  const [sourceLock, toolchainsLock] = await Promise.all([
    readRuntimeSourcesLock(sourceLockPath),
    readRuntimeToolchainsLock(toolchainsLockPath),
  ]);
  const source = artifactsForTarget({
    sourceLock,
    toolchainsLock,
    target: currentRuntimeTarget(),
  }).find((artifact) => artifact.kind === "component:native" && artifact.capability === "officecli");
  assert.equal(source?.archiveFormat, "binary");
  assert.equal(source?.stripComponents, undefined);
});

test("ZIP Runtime inputs without a strip rule extract without GNU tar", async () => {
  const [sourceLock, toolchainsLock, materializerSource] = await Promise.all([
    readRuntimeSourcesLock(sourceLockPath),
    readRuntimeToolchainsLock(toolchainsLockPath),
    readFile(materializeScript, "utf8"),
  ]);
  const rootZip = artifactsForTarget({
    sourceLock,
    toolchainsLock,
    target: currentRuntimeTarget(),
  }).find(
    (artifact) =>
      artifact.archiveFormat === "zip" && artifact.stripComponents === undefined,
  );
  assert.ok(rootZip, "the locked inputs must exercise a root ZIP extraction");
  assert.match(
    materializerSource,
    /async function extractArchive\(\{[\s\S]*?stripComponents = 0,/u,
  );
  assert.match(
    materializerSource,
    /async function extractZipArchiveWithNode\(\{ archive, output, stripComponents \}\)/u,
  );
  assert.doesNotMatch(materializerSource, /extractZipWithLockedTar/u);
  assert.match(
    materializerSource,
    /await extractZipArchive\(\{ archive, output, stripComponents, python \}\);/u,
  );
  assert.match(
    materializerSource,
    /async function extractWithLockedTar\(\{ archive, output, stripComponents, tarMember \}\)/u,
  );
  assert.match(
    materializerSource,
    /target === "win32-x64"\s+\? relative\(output, archive\)\.split\(sep\)\.join\("\/"\)\s+: archive/u,
  );
  assert.match(
    materializerSource,
    /if \(target !== "win32-x64"\) args\.push\("-C", output\);/u,
  );
  assert.match(
    materializerSource,
    /await run\(resolveLockedBuilderCommand\("tar"\), args, \{\s+label: `extract \$\{basename\(archive\)\} with locked tar`,\s+cwd: output,\s+\}\);/u,
  );
  assert.match(
    materializerSource,
    /target === "win32-x64" && command === "tar"[\s\S]*?System32", "tar\.exe"/u,
  );
});

test("toolchain lock rejects a prebuilt native binary with build commands or environment", async () => {
  const lock = await readRuntimeToolchainsLock(toolchainsLockPath);
  const badCommands = structuredClone(lock);
  const windowsRecipe = badCommands.targets["win32-x64"].nativeRecipes.find(
    (recipe) => recipe.name === "libreoffice",
  );
  windowsRecipe.commands = [["cmd", "/c", "ver"]];
  assert.throws(() => validateRuntimeToolchainsLock(badCommands), /invalid/u);

  const badEnvironment = structuredClone(lock);
  const prebuiltRecipe = badEnvironment.targets["win32-x64"].nativeRecipes.find(
    (recipe) => recipe.name === "libreoffice",
  );
  prebuiltRecipe.environment = { PATH: "host" };
  assert.throws(() => validateRuntimeToolchainsLock(badEnvironment), /invalid/u);
});

test("P1 command line tools accept the documented equals-form arguments", async () => {
  const root = await (
    await import("node:fs/promises")
  ).mkdtemp(join(tmpdir(), "primary-runtime-cli-"));
  const target = currentRuntimeTarget();
  try {
    await assert.rejects(
      () =>
        executeFile(process.execPath, [
          fetchScript,
          `--target=${target}`,
          `--cache=${join(root, "cache")}`,
          "--timeout-ms=999",
        ]),
      /timeout-ms must be an integer/u,
    );
    await assert.rejects(
      () =>
        executeFile(process.execPath, [
          fetchScript,
          `--target=${target}`,
          `--cache=${join(root, "cache")}`,
          "--timeout-ms=900001",
        ]),
      /timeout-ms must be an integer from 1000 through 900000/u,
    );
    await assert.rejects(
      () =>
        executeFile(process.execPath, [
          fetchScript,
          `--target=${target}`,
          `--cache=${join(root, "cache")}`,
          "--attempts=0",
        ]),
      /attempts must be an integer from 1 through 5/u,
    );
    await assert.rejects(
      () =>
        executeFile(process.execPath, [
          materializeScript,
          `--target=${target}`,
          `--source-cache=${join(root, "cache")}`,
          `--output=${join(root, "inputs")}`,
        ]),
      /must report a valid hosted builder image|requires declared builder tool|cache is missing locked/u,
    );
    await assert.rejects(
      () =>
        executeFile(
          process.execPath,
          [
            materializeScript,
            `--target=${target}`,
            `--source-cache=${join(root, "cache")}`,
            `--output=${join(root, "inputs")}`,
          ],
          {
            env: {
              ...process.env,
              DASWORK_PRIMARY_RUNTIME_BUILDER_IMAGE:
                "github-hosted:wrong-runner:20261004.123.1",
            },
          },
        ),
      /must report a valid hosted builder image/u,
    );
    await assert.rejects(
      () =>
        executeFile(process.execPath, [
          verifyInputsScript,
          `--target=${target}`,
          `--input-root=${join(root, "missing-inputs")}`,
        ]),
      /input manifest is missing or invalid/u,
    );
    await assert.rejects(
      () =>
        executeFile(process.execPath, [
          verifyPlatformScript,
          `--target=${target}`,
          `--archive=${join(root, "missing.zip")}`,
          `--output=${join(root, "platform-validation.json")}`,
        ]),
      /ENOENT/u,
    );
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("locked source fetching retries only transient transport failures", async () => {
  const source = await readFile(fetchScript, "utf8");
  assert.match(source, /--attempts/u);
  assert.match(source, /ECONNRESET/u);
  assert.match(source, /HTTP \(\?:408\|429\|5\\d\\d\)/u);
  assert.match(source, /if \(!isRetryableFetchError\(error\) \|\| attempt === options\.attempts\) break;/u);
  assert.match(source, /reusablePartial/u);
});

test("P1 scripts resolve default lock paths through file URLs safely on Windows", async () => {
  const scriptFiles = [
    fetchScript,
    materializeScript,
    verifyInputsScript,
    verifyPlatformScript,
    resolve(import.meta.dirname, "../scripts/build-runtime.mjs"),
    resolve(import.meta.dirname, "../scripts/verify-runtime.mjs"),
    resolve(import.meta.dirname, "../scripts/source-lock.mjs"),
  ];
  for (const scriptFile of scriptFiles) {
    const source = await readFile(scriptFile, "utf8");
    assert.match(source, /fileURLToPath/u, `${scriptFile} must use fileURLToPath`);
    assert.doesNotMatch(
      source,
      /new URL\([^)]*import\.meta\.url\)\.pathname/u,
      `${scriptFile} must not pass a file URL pathname to path.resolve`,
    );
  }
});

test("Runtime resolves locked language and Office tool paths for all release targets", async () => {
  const { runtimePayloadPaths } = await import("../scripts/runtime-inputs.mjs");
  const { targets } = JSON.parse(await readFile(toolchainsLockPath, "utf8"));
  for (const [target, toolchain] of Object.entries(targets)) {
    const paths = runtimePayloadPaths(target, toolchain);
    assert.ok(paths.node.startsWith("dependencies/node/"));
    assert.ok(paths.python.startsWith("dependencies/python/"));
    assert.match(paths.binaries.soffice, /soffice(?:\.com)?$/u);
    assert.match(paths.binaries.officecli, /officecli(?:\.exe)?$/u);
  }
});

test("materialization keeps source-build intermediates outside the immutable input root", async () => {
  const source = await readFile(materializeScript, "utf8");

  assert.match(
    source,
    /const workRoot = resolve\(\s*options\.outputRoot,\s*"\.\.",\s*`\$\{basename\(options\.outputRoot\)\}\.materialize-work`,/u,
  );
  assert.doesNotMatch(
    source,
    /join\(options\.outputRoot, "\.materialize-work"\)/u,
  );
});

test("Runtime manifest exposes OfficeCLI as a native binary without bundling presentation-skill", async () => {
  const [materializer, verifier] = await Promise.all([
    readFile(materializeScript, "utf8"),
    readFile(resolve(import.meta.dirname, "../scripts/verify-runtime.mjs"), "utf8"),
  ]);

  assert.match(materializer, /materializeOfficeCli/u);
  assert.match(verifier, /assertRuntimeBundleFiles\(manifest, entryMap\)/u);
  assert.doesNotMatch(materializer, /writeRuntimePluginMarketplace/u);
});

async function createInputFixture() {
  const root = await (
    await import("node:fs/promises")
  ).mkdtemp(join(tmpdir(), "primary-runtime-inputs-"));
  const inputRoot = join(root, "runtime-inputs");
  const target = currentRuntimeTarget();
  const toolchains = await readRuntimeToolchainsLock(toolchainsLockPath);
  const fixture = {
    root,
    inputRoot,
    target,
    runner: toolchains.targets[target].runner,
    sourceLockPath,
    toolchainsLockPath,
  };
  await mkdir(join(inputRoot, "dependencies/node/bin"), { recursive: true });
  await mkdir(join(inputRoot, "dependencies/native/officecli"), { recursive: true });
  await writeFile(
    join(inputRoot, "dependencies/node/bin/node"),
    "fixture runtime\n",
  );
  await writeFile(join(inputRoot, "dependencies/native/officecli/officecli"), "fixture officecli\n");
  await createFixtureManifest(fixture);
  return fixture;
}

async function createFixtureManifest(fixture) {
  const [sourceLock, toolchainsLock] = await Promise.all([
    readRuntimeSourcesLock(sourceLockPath),
    readRuntimeToolchainsLock(toolchainsLockPath),
  ]);
  const observedImage = `${toolchainsLock.targets[fixture.target].builder.identity}:20260920.314.1`;
  await writeRuntimeInputsManifest({
    inputRoot: fixture.inputRoot,
    target: fixture.target,
    sourceLockPath,
    toolchainsLockPath,
    artifacts: artifactsForTarget({
      sourceLock,
      toolchainsLock,
      target: fixture.target,
    }),
    patches: [],
    builder: {
      name: "@daswork/primary-runtime-materializer",
      version: toolchainsLock.materializerVersion,
      runner: fixture.runner,
      identity: toolchainsLock.targets[fixture.target].builder.identity,
      observedImage,
      observedImageSha256: sha256(observedImage),
      tools: toolchainsLock.targets[fixture.target].builder.tools.map(
        (command) => ({ command, versionSha256: "a".repeat(64) }),
      ),
    },
  });
}
