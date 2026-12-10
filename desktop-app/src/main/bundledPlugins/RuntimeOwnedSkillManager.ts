import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative } from 'node:path'

import { bundledSkillPathParts } from '../../../../primary-runtime/bundle-manifest.mjs'
import type { PrimaryRuntimeManifest } from '../primaryRuntime'

const MANAGED_SKILLS_DIRECTORY = 'daswork-primary-runtime'
const OWNER_MARKER = '.daswork-primary-runtime.json'

type RuntimeSkillSource = {
  name: string
  relativePath: string
  isEntry: boolean
  bytes: Buffer
  sha256: string
  mode: number
}

/**
 * Materializes only manifest-declared Runtime skills below a dedicated Codex
 * skills namespace. The namespace marker prevents an install from replacing a
 * user-owned directory that happens to use the same name.
 */
export class RuntimeOwnedSkillManager {
  constructor(
    private readonly input: {
      codexHome: string
      runtimeRoot: string
      bundleVersion: string
      manifest: Pick<PrimaryRuntimeManifest, 'bundledSkills'>
    }
  ) {}

  async reconcile(): Promise<{ copiedSkills: string[]; skillPaths: string[] }> {
    const codexHome = await realpath(this.input.codexHome)
    const skillsRoot = join(codexHome, 'skills')
    await mkdir(skillsRoot, { recursive: true })
    if (!(await lstat(skillsRoot)).isDirectory()) {
      throw new Error('Primary Runtime skills root is not a regular directory.')
    }
    const managedRoot = join(skillsRoot, MANAGED_SKILLS_DIRECTORY)
    const existing = await lstat(managedRoot).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null
      throw error
    })
    if (existing) await assertManagedRoot(managedRoot)
    const files = await this.resolveSources()
    const skills = files.filter((file) => file.isEntry)
    if (skills.length === 0 && !existing) return { copiedSkills: [], skillPaths: [] }

    const stagingParent = join(codexHome, '.tmp', 'primary-runtime-skills')
    await mkdir(stagingParent, { recursive: true })
    if (!isPathInside(codexHome, await realpath(stagingParent))) {
      throw new Error('Primary Runtime skill staging escapes Codex home.')
    }
    const stagingRoot = join(stagingParent, randomUUID())
    const backup = join(stagingParent, `previous-${randomUUID()}`)
    try {
      if (skills.length > 0) {
        await mkdir(stagingRoot)
        for (const file of files) {
          const destination = join(stagingRoot, file.relativePath)
          await mkdir(dirname(destination), { recursive: true })
          await writeFile(destination, file.bytes, { flag: 'wx', mode: file.mode })
        }
        await writeFile(
          join(stagingRoot, OWNER_MARKER),
          `${JSON.stringify(
            {
              owner: MANAGED_SKILLS_DIRECTORY,
              bundleVersion: this.input.bundleVersion,
              skills: skills.map(({ name, sha256 }) => ({ name, sha256 }))
            },
            null,
            2
          )}\n`,
          { flag: 'wx' }
        )
      }
      if (existing) await rename(managedRoot, backup)
      try {
        if (skills.length > 0) await rename(stagingRoot, managedRoot)
      } catch (error) {
        if (existing) await rename(backup, managedRoot)
        throw error
      }
      await rm(backup, { recursive: true, force: true }).catch(() => undefined)
      return {
        copiedSkills: skills.map(({ name }) => name),
        skillPaths: skills.map(({ name }) => join(managedRoot, name, 'SKILL.md'))
      }
    } finally {
      await rm(stagingRoot, { recursive: true, force: true }).catch(() => undefined)
    }
  }

  private async resolveSources(): Promise<RuntimeSkillSource[]> {
    const root = await realpath(this.input.runtimeRoot)
    const sources: RuntimeSkillSource[] = []

    for (const skill of this.input.manifest.bundledSkills) {
      const parts = bundledSkillPathParts(skill.path)
      if (!parts) throw new Error(`Primary Runtime bundled skill path is invalid: ${skill.path}`)
      const requestedPath = join(root, skill.path)
      const source = await realpath(requestedPath).catch(() => {
        throw new Error(`Primary Runtime bundled skill is missing: ${skill.path}`)
      })
      if (source !== requestedPath) {
        throw new Error(
          `Primary Runtime bundled skill resolves through another path: ${skill.path}`
        )
      }
      const details = await lstat(source)
      if (!details.isFile() || details.isSymbolicLink()) {
        throw new Error(`Primary Runtime bundled skill is not a regular file: ${skill.path}`)
      }
      const bytes = await readFile(source)
      const digest = createHash('sha256').update(bytes).digest('hex')
      if (bytes.length !== skill.sizeBytes || digest !== skill.sha256) {
        throw new Error(`Primary Runtime bundled skill digest does not match: ${skill.path}`)
      }

      sources.push({ ...parts, bytes, sha256: digest, mode: details.mode & 0o111 ? 0o755 : 0o644 })
    }
    return sources
  }
}

async function assertManagedRoot(path: string): Promise<void> {
  const details = await lstat(path)
  if (!details.isDirectory() || details.isSymbolicLink()) {
    throw new Error('Primary Runtime managed skills path is not a regular directory.')
  }
  let marker: unknown
  try {
    marker = JSON.parse(await readFile(join(path, OWNER_MARKER), 'utf8')) as unknown
  } catch {
    throw new Error('Primary Runtime refuses to replace an unowned Codex skills directory.')
  }
  if (
    !marker ||
    typeof marker !== 'object' ||
    (marker as { owner?: unknown }).owner !== MANAGED_SKILLS_DIRECTORY
  ) {
    throw new Error('Primary Runtime refuses to replace an unowned Codex skills directory.')
  }
}

function isPathInside(root: string, candidate: string): boolean {
  const distance = relative(root, candidate)
  return distance !== '' && !distance.startsWith('..') && !isAbsolute(distance)
}
