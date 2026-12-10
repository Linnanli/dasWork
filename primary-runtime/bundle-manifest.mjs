import schema from "./bundle-manifest.schema.json" with { type: "json" };

export const runtimeBundleFormatVersion = schema.properties.bundleFormatVersion.enum.at(-1);
// Format 4 remains readable during the existing Runtime upgrade and rollback.
export const officeSkillNames = Object.freeze(["office", "office-docx", "office-xlsx", "office-pptx"]);
export const documentSkillNames = Object.freeze(["docx", "xlsx", "pptx", "pdf"]);
export const requiredPythonPackages = Object.freeze([
  "python-pptx", "Pillow", "XlsxWriter", "python-docx", "openpyxl", "pandas",
]);
export const documentPythonPackages = Object.freeze([
  "defusedxml", "pdf2image", "pdfplumber", "pikepdf", "pypandoc-binary", "pypdf", "reportlab",
]);
export const documentNodePackages = Object.freeze(["docx", "tesseract.js", "tesseract.js-core"]);
export const documentBinaries = Object.freeze(["pdftotext", "pdfimages", "pandoc"]);
export const officeWorkflowFile = "daswork_office.py";
export const officeFontConfigFile = "fonts.conf";
export const runtimeManifestRecovery = "Primary Runtime manifest is missing or invalid. Install or repair using the latest Primary Runtime package.";
const targets = new Set(["darwin-x64", "darwin-arm64", "win32-x64", "linux-x64"]);

export function assertRuntimeBundleManifest(manifest, { allowSynthetic = false } = {}) {
  assertShape(manifest, schema, "runtime.json");
  const { platform, arch } = manifest.target;
  if (!targets.has(`${platform}-${arch}`)) invalid("target");
  if (manifest.syntheticTestOnly && !allowSynthetic) invalid("syntheticTestOnly");
  if (manifest.bundledPlugins && !manifest.syntheticTestOnly) invalid("bundledPlugins");

  const legacy = manifest.bundleFormatVersion === 4;
  const skills = legacy ? officeSkillNames : documentSkillNames;
  const skillEntries = skills.map((name) => `skills/${name}/SKILL.md`);
  const realDocumentBundle = !legacy && !manifest.syntheticTestOnly;
  assertInventory(manifest.binaries, [
    "pdfinfo", "pdftoppm", "soffice", ...(realDocumentBundle ? documentBinaries : []),
  ], "name", "binaries");
  assertInventory(manifest.binaries, [], "path", "binaries");
  assertInventory(manifest.nodePackages, [
    "pptxgenjs",
    ...(realDocumentBundle ? documentNodePackages : []),
    ...(manifest.syntheticTestOnly ? [manifest.syntheticTestOnly.requiredNodePackage] : []),
  ], "name", "nodePackages");
  assertInventory(manifest.python.packages, [
    ...requiredPythonPackages, ...(realDocumentBundle ? documentPythonPackages : []),
  ], "name", "python.packages");
  assertInventory(manifest.fonts, ["noto-sans-cjk-sc"], "name", "fonts");
  assertInventory(manifest.bundledSkills, skillEntries, "path", "bundledSkills");
  const foldedPaths = new Set();
  for (const { path, sizeBytes } of manifest.bundledSkills) {
    const parts = bundledSkillPathParts(path);
    const foldedPath = path.toLowerCase();
    if (!parts || !skills.includes(parts.name) || foldedPaths.has(foldedPath) ||
        (parts.isEntry && sizeBytes === 0) || (legacy && !parts.isEntry)) invalid("bundledSkills");
    foldedPaths.add(foldedPath);
  }
  assertInventory(manifest.sourceDigests, [], "path", "sourceDigests");
  return manifest;
}

export function bundledSkillPathParts(path) {
  if (!new RegExp(schema.properties.bundledSkills.items.properties.path.pattern, "u").test(path)) {
    return undefined;
  }
  const [, name, ...parts] = path.split("/");
  return { name, relativePath: [name, ...parts].join("/"), isEntry: parts.join("/") === "SKILL.md" };
}

export function pythonPackageMetadataPath(entry) {
  const name = entry.name.toLowerCase().replace(/[-_.]+/gu, "_");
  return `${entry.path}/${name}-${entry.version}.dist-info/METADATA`;
}

export function assertRuntimeBundleFiles(manifest, files) {
  const declaredSkillFiles = new Set(manifest.bundledSkills.map(({ path }) => path));
  for (const path of files.keys()) {
    if (path.startsWith("skills/") && !declaredSkillFiles.has(path)) invalid(`bundledSkills: ${path}`);
  }
  for (const path of [
    manifest.node.path,
    manifest.python.path,
    ...manifest.nodePackages.map((entry) => `${entry.path}/package.json`),
    ...manifest.python.packages.map(pythonPackageMetadataPath),
    `${manifest.python.packages.find(({ name }) => name === "openpyxl").path}/${officeWorkflowFile}`,
    ...manifest.binaries.map((entry) => entry.path),
    ...manifest.fonts.flatMap(({ path }) => [path, path.replace(/[^/]+$/u, officeFontConfigFile)]),
    ...manifest.bundledSkills.map((entry) => entry.path),
    ...manifest.sourceDigests.map((entry) => entry.path),
  ]) {
    if (!files.has(path)) {
      throw new Error(`Primary Runtime bundle is missing ${path}. ${runtimeManifestRecovery}`);
    }
  }
}

function assertInventory(items, required, field, location) {
  const values = new Set(items.map((item) => item[field]));
  if (values.size !== items.length || required.some((item) => !values.has(item))) {
    invalid(location);
  }
}

// The bundle schema uses only these structural JSON Schema keywords. Keep
// shape validation here so the offline builder and Desktop use one contract.
function assertShape(value, rule, location) {
  if (Object.hasOwn(rule, "const") && value !== rule.const) invalid(location);
  if (rule.enum && !rule.enum.includes(value)) invalid(location);
  switch (rule.type) {
    case "object":
      if (!value || typeof value !== "object" || Array.isArray(value)) invalid(location);
      for (const name of rule.required) {
        if (!Object.hasOwn(value, name)) invalid(`${location}.${name}`);
      }
      for (const [name, field] of Object.entries(rule.properties)) {
        if (Object.hasOwn(value, name)) assertShape(value[name], field, `${location}.${name}`);
      }
      if (rule.additionalProperties === false &&
          Object.keys(value).some((name) => !Object.hasOwn(rule.properties, name))) invalid(location);
      break;
    case "array":
      if (!Array.isArray(value) || value.length < rule.minItems) invalid(location);
      value.forEach((item, index) => assertShape(item, rule.items, `${location}[${index}]`));
      break;
    case "string":
      if (typeof value !== "string" || value.length < (rule.minLength ?? 0) ||
          (rule.pattern && !new RegExp(rule.pattern, "u").test(value))) invalid(location);
      break;
    case "integer":
      if (!Number.isSafeInteger(value) || value < rule.minimum) invalid(location);
      break;
    case "boolean":
      if (typeof value !== "boolean") invalid(location);
      break;
  }
}

function invalid(location) {
  throw new Error(`${runtimeManifestRecovery} (${location})`);
}
