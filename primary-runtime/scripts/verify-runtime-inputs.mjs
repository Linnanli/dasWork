#!/usr/bin/env node

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { lstat, mkdtemp, open, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, delimiter, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  assertRuntimeInputsManifest,
  readRuntimeToolchainsLock,
  runtimePayloadPaths,
  verifyCodexLibreOfficeManifest,
  verifyLibreOfficeSourceReport,
} from "./runtime-inputs.mjs";
import { readRuntimeSourcesLock, runtimeFontPathForComponent, sha256 } from "./source-lock.mjs";
import { assertNativeRuntimeTarget, parseRuntimeTargetOption } from "./runtime-target.mjs";
import { officeFontConfigFile, officeWorkflowFile } from "../bundle-manifest.mjs";

const defaultCommandTimeoutMs = positiveIntegerEnv(
  "DASWORK_PRIMARY_RUNTIME_VERIFY_COMMAND_TIMEOUT_MS",
  5 * 60 * 1000,
);
const capturedCommandOutputBytes = 1024 * 1024;
const officeFixtureRoot = fileURLToPath(
  new URL("../fixtures/officecli/", import.meta.url),
);

const options = parseArgs(process.argv.slice(2));
const target = assertNativeRuntimeTarget(options.target);
const sourceLock = await readRuntimeSourcesLock(options.sourceLock);
const { manifest } = await assertRuntimeInputsManifest({
  inputRoot: options.inputRoot,
  target,
  sourceLockPath: options.sourceLock,
  toolchainsLockPath: options.toolchainsLock,
  expectedObservedBuilderImage:
    process.env.DASWORK_PRIMARY_RUNTIME_BUILDER_IMAGE,
});
const commands = [];
const toolchains = await readRuntimeToolchainsLock(options.toolchainsLock);
const payload = runtimePayloadPaths(target, toolchains.targets[target]);
const binaries = Object.fromEntries(
  Object.entries({ ...payload.binaries, node: payload.node, python: payload.python })
    .map(([name, path]) => [name, join(options.inputRoot, path)]),
);
const popplerNames = Object.entries(payload.binaries)
  .filter(([, path]) => path.startsWith("dependencies/native/poppler/"))
  .map(([name]) => name);

for (const [label, path] of Object.entries(binaries)) {
  await assertTargetExecutable(path, target, label);
}
commands.push(
  await assertNativeDependencyClosure({
    target,
    nativeRoot: join(options.inputRoot, "dependencies/native"),
    entrypoints: popplerNames.map((name) => binaries[name]),
  }),
);
const fonts = await findLockedFonts({
  inputRoot: options.inputRoot,
  sourceLock,
});
const font = fonts[0];

for (const name of popplerNames) {
  commands.push(await runCommand(`poppler-${name}-version`, binaries[name], ["-v"]));
}
commands.push(await runCommand("pandoc-version", binaries.pandoc, ["--version"]));
const documents = await smokeDocumentDependencies();
commands.push(...documents.commands);
const receipt = {
  schemaVersion: "daswork-primary-runtime-input-validation.v1",
  status: "verified",
  target,
  runner: process.env.RUNNER_IMAGE ?? manifest.builder.runner,
  inputManifestSha256: sha256(
    await readFile(join(options.inputRoot, "runtime-inputs.manifest.json")),
  ),
  sourceLockSha256: manifest.sourceLockSha256,
  toolchainsLockSha256: manifest.toolchainsLockSha256,
  font: {
    path: relative(options.inputRoot, font.path).split(sep).join("/"),
    sha256: sha256(await readFile(font.path)),
  },
  documentDependencies: documents.evidence,
  commands,
  productionTrust: false,
};
if (options.receiptPath) {
  await writeFile(options.receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
}
process.stdout.write(`${JSON.stringify(receipt, null, 2)}\n`);

async function smokeDocumentDependencies() {
  const directory = await mkdtemp(join(tmpdir(), "primary-runtime-document-smoke-"));
  const smokeCommands = [];
  const fonts = target.startsWith("win32") ? undefined : {
    FONTCONFIG_FILE: join(dirname(font.path), officeFontConfigFile),
    XDG_CACHE_HOME: join(directory, "font-cache"),
  };
  try {
    const component = sourceLock.components.native.find((entry) => entry.capability === "libreoffice" && entry.platforms.includes(target));
    const sofficeSha256 = manifest.files.find((file) => file.path === payload.binaries.soffice)?.sha256;
    const publisherManifest = /-codex\.[0-9]+$/u.test(component.version)
      ? await verifyCodexLibreOfficeManifest({
          inputRoot: options.inputRoot,
          target,
          version: component.version,
          sofficeSha256,
        })
      : undefined;
    const sourceReport = !publisherManifest && target.startsWith("darwin")
      ? await verifyLibreOfficeSourceReport({
          inputRoot: options.inputRoot,
          target,
          sourceLock,
          sofficeSha256,
        })
      : undefined;
    const node = await runCommand("node-version", binaries.node, ["--version"], undefined, { captureOutput: true });
    if (node.output.toString().trim() !== `v${toolchains.targets[target].node.version}`) {
      throw new Error("AT-RT-INPUT-01 blocked: bundled Node.js version differs from lock.");
    }
    smokeCommands.push(stripCommandOutput(node));
    const python = await runCommand("python-version", binaries.python, ["-I", "--version"], undefined, { captureOutput: true });
    if (python.output.toString().trim() !== `Python ${toolchains.targets[target].python.version.split("+")[0]}`) {
      throw new Error("AT-RT-INPUT-01 blocked: bundled Python version differs from lock.");
    }
    smokeCommands.push(stripCommandOutput(python));
    const profileAndFlags = [
      ...(target.startsWith("darwin") ? ["-env:DASWORK_HEADLESS_NO_IPC=1"] : []),
      `-env:UserInstallation=${pathToFileURL(join(directory, "profile")).href}`,
      "--headless", "--nologo", "--norestore",
    ];
    const soffice = await runCommand("libreoffice-version", binaries.soffice, [...profileAndFlags, "--version"], fonts, { captureOutput: true });
    const [productName, version, buildId] = soffice.output.toString("utf8").trim().split(/\s+/u);
    const expectedProductName = publisherManifest || sourceReport ? "LibreOfficeDev" : "LibreOffice";
    // The publisher labels its patched distribution separately from the native build banner.
    const matchesLock = publisherManifest ? buildId === publisherManifest.sourceRef : version === component.version;
    if (productName !== expectedProductName || !matchesLock) {
      throw new Error("AT-RT-INPUT-01 blocked: bundled LibreOffice version differs from lock.");
    }
    smokeCommands.push(stripCommandOutput(soffice));
    const evidence = {
      ...(sourceReport ? { libreOfficeSourceBuild: sourceReport } : {}),
      ...(publisherManifest ? { codexLibreOffice: { ...publisherManifest, nativeVersion: version } } : {}),
    };
    if (options.inputsOnly) return { evidence, commands: smokeCommands };

    smokeCommands.push(await runCommand("node-pptxgenjs-create", binaries.node, [
      "-e", [
        "const PptxGenJS = require(process.argv[1]);",
        "const deck = new PptxGenJS();",
        "deck.addSlide().addText('Primary Runtime smoke', { x: 1, y: 1 });",
        "deck.writeFile({ fileName: process.argv[2] }).catch(error => { console.error(error); process.exitCode = 1; });",
      ].join("\n"), join(options.inputRoot, "dependencies/node/node_modules/pptxgenjs"),
      join(directory, "node-smoke.pptx"),
    ]));
    const packages = join(options.inputRoot, payload.pythonPackages);
    smokeCommands.push(await runCommand("office-create-edit-and-recalculate", binaries.python, [
      "-I", "-B", fileURLToPath(new URL("./smoke-office.py", import.meta.url)),
      packages, officeFixtureRoot, directory, binaries.soffice, join(packages, officeWorkflowFile),
    ], fonts));
    if (options.skillsRoot) {
      smokeCommands.push(await runCommand("claude-document-skills", binaries.python, [
        "-B", fileURLToPath(new URL("./smoke-document-skills.py", import.meta.url)),
        options.skillsRoot, binaries.node, font.path,
      ], {
        ...fonts,
        DASWORK_SOFFICE: binaries.soffice,
        PYPANDOC_PANDOC: binaries.pandoc,
        PYTHONPATH: packages,
        NODE_PATH: join(options.inputRoot, "dependencies/node/node_modules"),
        PATH: [dirname(binaries.pdftoppm), process.env.PATH].filter(Boolean).join(delimiter),
      }));
    }

    const formats = {};
    const renderedInputs = {
      docx: ["runtime-smoke.docx", "pdf:writer_pdf_Export"],
      xlsx: ["print-area.xlsx", "pdf:calc_pdf_Export"],
      pptx: ["runtime-smoke.pptx", 'pdf:impress_pdf_Export:{"ExportHiddenSlides":{"type":"boolean","value":"true"}}'],
    };
    for (const [extension, [name, filter]] of Object.entries(renderedInputs)) {
      const path = join(directory, name);
      const output = join(directory, `${basename(name, `.${extension}`)}.pdf`);
      smokeCommands.push(await runCommand(`libreoffice-convert-${extension}`, binaries.soffice, [
        ...profileAndFlags, "--convert-to", filter, "--outdir", directory, path,
      ], fonts));
      const bytes = await readFile(output);
      if (bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
        throw new Error(`AT-RT-INPUT-01 blocked: LibreOffice did not produce a PDF from ${extension}.`);
      }
      const info = await runCommand(`libreoffice-pdfinfo-${extension}`, binaries.pdfinfo, [output], undefined, { captureOutput: true });
      const pages = Number(info.output.toString().match(/^Pages:\s+(\d+)/mu)?.[1]);
      if (!pages || (extension !== "xlsx" && pages !== 2)) {
        throw new Error(`AT-RT-INPUT-01 blocked: unexpected ${extension} PDF page count.`);
      }
      smokeCommands.push(stripCommandOutput(info));
      const imagePrefix = join(directory, extension);
      smokeCommands.push(await runCommand(`libreoffice-render-${extension}`, binaries.pdftoppm, [
        "-f", String(pages), "-l", String(pages), "-singlefile", "-r", "72", "-png", output, imagePrefix,
      ]));
      const image = await readFile(`${imagePrefix}.png`);
      if (!image.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
        throw new Error(`AT-RT-INPUT-01 blocked: unable to rasterize ${extension} preview.`);
      }
      formats[extension] = { pages, inputSha256: sha256(await readFile(path)), pdfSha256: sha256(bytes) };
    }
    return { evidence: { ...evidence, formats }, commands: smokeCommands };
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function assertTargetExecutable(path, target, label) {
  let details;
  try {
    details = await lstat(path);
  } catch {
    throw new Error(`AT-RT-INPUT-01 blocked: ${label} executable is missing.`);
  }
  if (!details.isFile() || details.isSymbolicLink() || details.size < 4) {
    throw new Error(`AT-RT-INPUT-01 blocked: ${label} is not a regular executable.`);
  }
  const header = await readFirstBytes(path, 4);
  if (!hasExpectedExecutableHeader(header, target, label)) {
    throw new Error(`AT-RT-INPUT-01 blocked: ${label} has the wrong executable format for ${target}.`);
  }
}

/**
 * A successful smoke test alone is not enough evidence that the archive is
 * self-contained: a hosted runner can happen to provide a developer-library
 * dependency.  Inspect every native ELF/Mach-O object and reject dependency
 * paths outside the Runtime or the platform's documented system locations.
 * PE imports are parsed directly so this check does not depend on a mutable
 * Visual Studio installation on the Windows runner.
 */
async function assertNativeDependencyClosure({ target, nativeRoot, entrypoints }) {
  if (target.startsWith("win32")) {
    return inspectPeDependencyClosure({ nativeRoot, entrypoints });
  }
  const objects = [...new Set(entrypoints)].sort((left, right) => left.localeCompare(right));
  const inspected = [];
  for (const object of objects) {
    const result = target.startsWith("darwin")
      ? await inspectMachODependencies({ object, nativeRoot })
      : await inspectElfDependencies({ object, nativeRoot });
    inspected.push(`${relative(nativeRoot, object)}\n${result}`);
  }
  return {
    name: "native-dependency-closure",
    executable: target.startsWith("darwin") ? "otool" : "ldd",
    args: [String(objects.length), "native-entrypoints"],
    resultSha256: sha256(inspected.join("\n")),
  };
}

async function inspectPeDependencyClosure({ nativeRoot, entrypoints }) {
  const nativeFiles = [];
  await walk(nativeRoot, async (path) => {
    if (/\.(?:exe|dll)$/iu.test(path)) nativeFiles.push(path);
  });
  if (nativeFiles.length === 0 || entrypoints.length === 0) {
    throw new Error("AT-RT-INPUT-01 blocked: native PE dependency closure has no executable or DLL payload.");
  }
  const bundledLibraries = new Set(
    nativeFiles.map((path) => basename(path).toLowerCase()),
  );
  const inspected = [];
  for (const path of [...new Set(entrypoints)].sort((left, right) => left.localeCompare(right))) {
    const imports = readPeImports(await readFile(path));
    for (const imported of imports) {
      if (bundledLibraries.has(imported) || isWindowsSystemLibrary(imported)) {
        continue;
      }
      throw new Error(
        `AT-RT-INPUT-01 blocked: ${relative(nativeRoot, path)} imports unbundled ${imported}.`,
      );
    }
    inspected.push(`${relative(nativeRoot, path)}\n${imports.join("\n")}`);
  }
  return {
    name: "native-dependency-closure",
    executable: "internal-pe-import-parser",
    args: [String(entrypoints.length), "native-pe-entrypoints"],
    resultSha256: sha256(inspected.join("\n")),
  };
}

function readPeImports(bytes) {
  if (bytes.length < 0x40) {
    throw new Error("AT-RT-INPUT-01 blocked: native PE dependency payload is truncated.");
  }
  const peOffset = bytes.readUInt32LE(0x3c);
  if (
    bytes.subarray(0, 2).toString("ascii") !== "MZ" ||
    peOffset + 24 > bytes.length ||
    bytes.subarray(peOffset, peOffset + 4).toString("ascii") !== "PE\u0000\u0000"
  ) {
    throw new Error("AT-RT-INPUT-01 blocked: native PE dependency payload is malformed.");
  }
  const sectionCount = bytes.readUInt16LE(peOffset + 6);
  const optionalSize = bytes.readUInt16LE(peOffset + 20);
  const optionalOffset = peOffset + 24;
  const optionalMagic = bytes.readUInt16LE(optionalOffset);
  const directoryOffset =
    optionalMagic === 0x10b
      ? optionalOffset + 96
      : optionalMagic === 0x20b
        ? optionalOffset + 112
        : -1;
  if (directoryOffset < 0 || directoryOffset + 16 > bytes.length) {
    throw new Error("AT-RT-INPUT-01 blocked: native PE optional header is malformed.");
  }
  const importRva = bytes.readUInt32LE(directoryOffset + 8);
  if (importRva === 0) return [];
  const sectionOffset = optionalOffset + optionalSize;
  const rvaToOffset = (rva) => {
    for (let index = 0; index < sectionCount; index += 1) {
      const section = sectionOffset + index * 40;
      if (section + 40 > bytes.length) break;
      const virtualSize = bytes.readUInt32LE(section + 8);
      const virtualAddress = bytes.readUInt32LE(section + 12);
      const rawSize = bytes.readUInt32LE(section + 16);
      const rawOffset = bytes.readUInt32LE(section + 20);
      if (rva >= virtualAddress && rva < virtualAddress + Math.max(virtualSize, rawSize)) {
        return rawOffset + rva - virtualAddress;
      }
    }
    throw new Error("AT-RT-INPUT-01 blocked: native PE import RVA is outside its sections.");
  };
  const imports = [];
  for (let descriptor = rvaToOffset(importRva); descriptor + 20 <= bytes.length; descriptor += 20) {
    const nameRva = bytes.readUInt32LE(descriptor + 12);
    if (nameRva === 0) break;
    const nameOffset = rvaToOffset(nameRva);
    const end = bytes.indexOf(0, nameOffset);
    if (end < nameOffset) {
      throw new Error("AT-RT-INPUT-01 blocked: native PE import name is malformed.");
    }
    imports.push(bytes.subarray(nameOffset, end).toString("ascii").toLowerCase());
  }
  return [...new Set(imports)].sort((left, right) => left.localeCompare(right));
}

function isWindowsSystemLibrary(name) {
  return (
    /^api-ms-win-[a-z0-9-]+\.dll$/u.test(name) ||
    /^ext-ms-win-[a-z0-9-]+\.dll$/u.test(name) ||
    new Set([
      "advapi32.dll",
      "bcrypt.dll",
      "comctl32.dll",
      "comdlg32.dll",
      "crypt32.dll",
      "dwmapi.dll",
      "gdi32.dll",
      "gdiplus.dll",
      "imm32.dll",
      "kernel32.dll",
      "kernelbase.dll",
      "mpr.dll",
      "msimg32.dll",
      "netapi32.dll",
      "ntdll.dll",
      "ole32.dll",
      "oleacc.dll",
      "oleaut32.dll",
      "propsys.dll",
      "psapi.dll",
      "rpcrt4.dll",
      "secur32.dll",
      "setupapi.dll",
      "shell32.dll",
      "shlwapi.dll",
      "ucrtbase.dll",
      "user32.dll",
      "userenv.dll",
      "version.dll",
      "winhttp.dll",
      "winmm.dll",
      "winspool.drv",
      "wintrust.dll",
      "ws2_32.dll",
    ]).has(name)
  );
}

async function inspectMachODependencies({ object, nativeRoot }) {
  const { output: outputBytes } = await runRawCommand({
    file: "otool",
    args: ["-L", object],
    name: `otool ${relative(nativeRoot, object)}`,
  });
  const output = outputBytes.toString("utf8");
  for (const line of output.split(/\r?\n/u).slice(1)) {
    const match = line.trim().match(/^(.+?)\s+\(/u);
    if (!match) continue;
    const dependency = match[1];
    if (basename(dependency) === basename(object)) continue;
    if (
      dependency.startsWith("@") ||
      dependency.startsWith("/usr/lib/") ||
      dependency.startsWith("/System/Library/")
    ) {
      continue;
    }
    if (!isPathInside(nativeRoot, dependency)) {
      throw new Error(
        `AT-RT-INPUT-01 blocked: ${relative(nativeRoot, object)} links host dependency ${dependency}.`,
      );
    }
  }
  return output;
}

async function inspectElfDependencies({ object, nativeRoot }) {
  const { output: outputBytes } = await runRawCommand({
    file: "ldd",
    args: [object],
    name: `ldd ${relative(nativeRoot, object)}`,
  });
  const output = outputBytes.toString("utf8");
  for (const line of output.split(/\r?\n/u)) {
    if (/not found/iu.test(line)) {
      throw new Error(
        `AT-RT-INPUT-01 blocked: ${relative(nativeRoot, object)} has an unresolved ELF dependency: ${line.trim()}.`,
      );
    }
    const match = line.match(/=>\s+(\/[^\s(]+)/u) ?? line.match(/^\s*(\/[^\s(]+)/u);
    if (!match) continue;
    const dependency = match[1];
    if (
      dependency.startsWith("/lib/") ||
      dependency.startsWith("/lib64/") ||
      dependency.startsWith("/usr/lib/") ||
      isPathInside(nativeRoot, dependency)
    ) {
      continue;
    }
    throw new Error(
      `AT-RT-INPUT-01 blocked: ${relative(nativeRoot, object)} links host dependency ${dependency}.`,
    );
  }
  return output;
}

function isPathInside(root, candidate) {
  const diff = relative(resolve(root), resolve(candidate));
  return diff !== "" && !diff.startsWith("..") && !diff.split(sep).includes("..");
}

function hasExpectedExecutableHeader(header, target, label) {
  if (label === "soffice" && header.subarray(0, 2).toString("ascii") === "#!") return true;
  if (header.length < 4) return false;
  if (target.startsWith("win32")) return header.subarray(0, 2).toString("ascii") === "MZ";
  if (target.startsWith("linux")) return header[0] === 0x7f && header.subarray(1, 4).toString("ascii") === "ELF";
  const magic = header.readUInt32BE(0);
  return magic === 0xfeedfacf || magic === 0xcffaedfe || magic === 0xcafebabe || magic === 0xbebafeca;
}




async function findLockedFonts({ inputRoot, sourceLock }) {
  const fonts = [];
  for (const component of sourceLock.components.fonts) {
    const path = join(inputRoot, runtimeFontPathForComponent(component));
    const header = await readFirstBytes(path, 4).catch((error) => {
      if (error && error.code === "ENOENT") {
        throw new Error(
          `AT-RT-INPUT-01 blocked: locked Runtime default font is missing: ${runtimeFontPathForComponent(component)}.`,
        );
      }
      throw error;
    });
    const signature = header.toString("ascii");
    if (!["\u0000\u0001\u0000\u0000", "OTTO", "true", "typ1"].includes(signature)) {
      throw new Error(
        `AT-RT-INPUT-01 blocked: locked Runtime default font is not a supported OpenType payload: ${runtimeFontPathForComponent(component)}.`,
      );
    }
    fonts.push({ name: component.name, path });
  }
  if (fonts.length === 0) {
    throw new Error("AT-RT-INPUT-01 blocked: no locked Chinese font was declared.");
  }
  return fonts;
}

async function walk(root, onFile) {
  let children;
  try {
    children = await readdir(root, { withFileTypes: true });
  } catch {
    throw new Error(`AT-RT-INPUT-01 blocked: required Runtime directory is missing: ${root}`);
  }
  for (const child of children) {
    const path = join(root, child.name);
    if (child.isSymbolicLink()) {
      throw new Error(`AT-RT-INPUT-01 blocked: Runtime input has symbolic link ${path}.`);
    }
    if (child.isDirectory()) await walk(path, onFile);
    else if (child.isFile()) await onFile(path);
    else throw new Error(`AT-RT-INPUT-01 blocked: Runtime input has unsupported entry ${path}.`);
  }
}

async function readFirstBytes(path, length) {
  const handle = await open(path, "r");
  try {
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

function stripCommandOutput(command) {
  const { output, ...withoutOutput } = command;
  return withoutOutput;
}

async function runCommand(name, file, args, environment = undefined, options = {}) {
  process.stderr.write(
    `[primary-runtime:verify-inputs] start ${name} (timeout ${defaultCommandTimeoutMs}ms)\n`,
  );
  const { output, elapsedMs, exitCode } = await runRawCommand({
    file,
    args,
    environment,
    name,
  });
  process.stderr.write(`[primary-runtime:verify-inputs] ok ${name} (${elapsedMs}ms)\n`);
  return {
    name,
    executable: basename(file),
    args,
    exitCode,
    resultSha256: createHash("sha256").update(output).digest("hex"),
    ...(options.captureOutput ? { output } : {}),
  };
}

async function runRawCommand({
  file,
  args,
  environment = undefined,
  name,
}) {
  return new Promise((resolveCommand, rejectCommand) => {
    const startedAt = Date.now();
    const child = spawn(file, args, {
      env: { ...process.env, PYTHONDONTWRITEBYTECODE: "1", ...environment, NO_PROXY: "*" },
      stdio: ["ignore", "pipe", "pipe"],
    });
    const output = [];
    let settled = false;
    let timedOut = false;
    const finish = (callback) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      callback();
    };
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => {
        if (!settled) child.kill("SIGKILL");
      }, 5_000).unref();
    }, defaultCommandTimeoutMs);
    timer.unref();
    child.stdout.on("data", (chunk) => output.push(Buffer.from(chunk)));
    child.stderr.on("data", (chunk) => output.push(Buffer.from(chunk)));
    child.once("error", (error) => finish(() => rejectCommand(error)));
    child.once("exit", (code, signal) => {
      finish(() => {
        const elapsedMs = Date.now() - startedAt;
        const outputBytes = Buffer.concat(output);
        const capturedOutput = outputBytes.toString("utf8").slice(-capturedCommandOutputBytes);
        if (code === 0 && !timedOut) {
          resolveCommand({ output: outputBytes, elapsedMs, exitCode: code });
          return;
        }
        const reason = timedOut
          ? `timed out after ${defaultCommandTimeoutMs}ms`
          : `failed with ${code ?? signal ?? "unknown"}`;
        rejectCommand(
          new Error(`${name} ${reason}: ${capturedOutput.slice(-500) || "no command output"}`),
        );
      });
    });
  });
}

function positiveIntegerEnv(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return fallback;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer number of milliseconds.`);
  }
  return value;
}


function parseArgs(argv) {
  const inputsOnly = argv.includes("--inputs-only");
  const args = argv.filter((argument) => argument !== "--inputs-only");
  const target = parseRuntimeTargetOption(args);
  const values = new Map();
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (!argument.startsWith("--")) throw new Error(`Unknown argument: ${argument}`);
    const separator = argument.indexOf("=");
    const name = separator < 0 ? argument : argument.slice(0, separator);
    if (!new Set(["--target", "--input-root", "--skills-root", "--receipt", "--source-lock", "--toolchains-lock"]).has(name)) {
      throw new Error(`Unknown argument: ${argument}`);
    }
    const value = separator < 0 ? args[++index] : argument.slice(separator + 1);
    if (!value || value.startsWith("--")) throw new Error(`Expected a value for ${name}.`);
    if (values.has(name)) throw new Error(`Duplicate argument: ${name}`);
    values.set(name, value);
  }
  const required = (name) => {
    const value = values.get(name);
    if (!value) throw new Error(`Expected ${name} <path>.`);
    return resolve(value);
  };
  return {
    inputsOnly,
    target: target ?? required("--target"),
    inputRoot: required("--input-root"),
    skillsRoot: values.has("--skills-root") ? resolve(values.get("--skills-root")) : undefined,
    receiptPath: values.has("--receipt") ? resolve(values.get("--receipt")) : undefined,
    sourceLock: resolve(
      values.get("--source-lock") ??
        fileURLToPath(new URL("../runtime-sources.lock.json", import.meta.url)),
    ),
    toolchainsLock: resolve(
      values.get("--toolchains-lock") ??
        fileURLToPath(
          new URL("../runtime-toolchains.lock.json", import.meta.url),
        ),
    ),
  };
}
