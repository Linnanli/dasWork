import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
export const sourceLockSchema = "daswork-primary-runtime-sources.v3";
export const supportedRuntimeTargets = Object.freeze([
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "linux-x64",
]);

const supportedTargets = new Set(supportedRuntimeTargets);
const sourceLockKeys = new Set([
  "schemaVersion",
  "builderVersion",
  "candidate",
  "components",
]);
const candidateKeys = new Set([
  "name",
  "version",
  "source",
  "sha256",
  "license",
]);
const componentKeys = new Set([
  "name",
  "capability",
  "version",
  "source",
  "sha256",
  "license",
  "platforms",
  "entryRequired",
]);
const fontComponentKeys = new Set([...componentKeys, "defaultFace"]);
const fontDefaultFaceKeys = new Set(["path", "family", "weight", "style"]);
const componentGroups = Object.freeze(["node", "python", "native", "fonts"]);
const componentGroupKeys = new Set(componentGroups);
const unresolvedValue = /^(?:unresolved|pending|awaiting|unknown|tbd|latest|main|master|head)$/iu;
const floatingVersion = /(?:[~^*<>=|]|\bx\b|\bX\b|\s)/u;
export async function readRuntimeSourcesLock(path) {
  return validateRuntimeSourcesLock(JSON.parse(await readFile(path, "utf8")));
}
export function validateRuntimeSourcesLock(value) {
  if (
    !isPlainObject(value) ||
    hasUnexpectedKeys(value, sourceLockKeys) ||
    value.schemaVersion !== sourceLockSchema ||
    !isResolvedValue(value.builderVersion) ||
    !isValidCandidate(value.candidate) ||
    !isPlainObject(value.components) ||
    hasUnexpectedKeys(value.components, componentGroupKeys)
  ) {
    throw new Error("Primary Runtime source lock has an invalid schema.");
  }

  for (const group of componentGroups) {
    const entries = value.components[group];
    const groupNames = new Set();
    let hasInvalidEntry = false;
    if (Array.isArray(entries)) {
      for (const entry of entries) {
        if (!isComponent(entry, group) || groupNames.has(entry.name)) {
          hasInvalidEntry = true;
          break;
        }
        groupNames.add(entry.name);
      }
    }
    const mayBeEmpty = group === "node" || group === "python";
    if (
      !Array.isArray(entries) ||
      (!mayBeEmpty && entries.length === 0) ||
      hasInvalidEntry
    ) {
      throw new Error(`Primary Runtime source lock has invalid ${group} components.`);
    }
  }
  return value;
}

export function assertApprovedSources(lock) {
  const validated = validateRuntimeSourcesLock(lock);
  for (const group of componentGroups) {
    const coverageByCapability = new Map();
    for (const component of validated.components[group]) {
      const capability = component.capability ?? component.name;
      const coveredTargets = coverageByCapability.get(capability) ?? new Set();
      for (const target of component.platforms) coveredTargets.add(target);
      coverageByCapability.set(capability, coveredTargets);
    }
    for (const [capability, coveredTargets] of coverageByCapability) {
      if (coveredTargets.size !== supportedRuntimeTargets.length) {
        throw new Error(
          `AT-RT-PROVENANCE-01 blocked: ${group} capability ${capability} does not cover every release target.`,
        );
      }
    }
  }
  return validated;
}

export function canonicalFileManifest(files) {
  return `${[...files]
    .sort((left, right) => left.path.localeCompare(right.path))
    .map((entry) => `${entry.mode}\t${entry.sha256}\t${entry.path}`)
    .join("\n")}\n`;
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function runtimeFontPathForComponent(component) {
  return `fonts/${component.name}/${component.defaultFace.path}`;
}

function isValidCandidate(candidate) {
  return (
    isPlainObject(candidate) &&
    !hasUnexpectedKeys(candidate, candidateKeys) &&
    candidate.name === "anthropics/skills" &&
    /^[a-f0-9]{40}$/u.test(candidate.version) &&
    candidate.source === `https://codeload.github.com/anthropics/skills/tar.gz/${candidate.version}` &&
    isSha256(candidate.sha256) &&
    candidate.license === "Apache-2.0"
  );
}

function isComponent(component, group) {
  const allowedKeys = group === "fonts" ? fontComponentKeys : componentKeys;
  return (
    isPlainObject(component) &&
    !hasUnexpectedKeys(component, allowedKeys) &&
    isResolvedValue(component.name) &&
    (component.capability === undefined || isResolvedValue(component.capability)) &&
    isExactVersion(component.version) &&
    isHttpsUrl(component.source) &&
    isSha256(component.sha256) &&
    isResolvedValue(component.license) &&
    (component.entryRequired === undefined || typeof component.entryRequired === "boolean") &&
    Array.isArray(component.platforms) &&
    component.platforms.length > 0 &&
    component.platforms.every((target) => supportedTargets.has(target)) &&
    new Set(component.platforms).size === component.platforms.length &&
    (group === "fonts"
      ? isFontDefaultFace(component.defaultFace)
      : component.defaultFace === undefined)
  );
}

function isFontDefaultFace(value) {
  return (
    isPlainObject(value) &&
    !hasUnexpectedKeys(value, fontDefaultFaceKeys) &&
    isOtfRelativePath(value.path) &&
    isResolvedValue(value.family) &&
    value.weight === 400 &&
    value.style === "normal"
  );
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasUnexpectedKeys(value, allowed) {
  return Object.keys(value).some((key) => !allowed.has(key));
}

function isMeaningfulString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isResolvedValue(value) {
  return isMeaningfulString(value) && !unresolvedValue.test(value.trim());
}

function isExactVersion(value) {
  return isResolvedValue(value) && !floatingVersion.test(value);
}

function isSha256(value) {
  return typeof value === "string" && /^[a-f0-9]{64}$/u.test(value);
}

function isRelativePath(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    !value.startsWith("/") &&
    !/^[A-Za-z]:/u.test(value) &&
    !value.includes("\\") &&
    !value.split("/").includes("") &&
    !value.split("/").includes(".") &&
    !value.split("/").includes("..")
  );
}

function isOtfRelativePath(value) {
  return isRelativePath(value) && /\.otf$/iu.test(value);
}

function isHttpsUrl(value) {
  if (typeof value !== "string" || unresolvedValue.test(value)) return false;
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash
    );
  } catch {
    return false;
  }
}
