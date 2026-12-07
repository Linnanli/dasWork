import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { RuntimeOwnedSkillManager } from './RuntimeOwnedSkillManager'

const directories: string[] = []

afterEach(async () => {
  await Promise.all(
    directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true }))
  )
})

describe('RuntimeOwnedSkillManager', () => {
  it('preserves an unmarked user directory under the old brand name', async () => {
    const fixture = await createFixture()
    const legacy = join(fixture.codexHome, 'skills', 'dascowork-primary-runtime')
    await mkdir(legacy, { recursive: true })
    await writeFile(join(legacy, 'SKILL.md'), '# User skill')
    await fixture.manager().reconcile()
    expect(await readFile(join(legacy, 'SKILL.md'), 'utf8')).toBe('# User skill')
  })
  it('replaces only its own Skill with the exact checked-in bytes', async () => {
    const fixture = await createFixture()
    const initial = await fixture.manager().reconcile()
    const replacement = await createSkill(fixture.runtimeRoot, {
      directory: 'officecli',
      content: '# Updated Skill\n'
    })
    const updated = await fixture.manager({ bundledSkills: [replacement] }).reconcile()
    expect(updated).toEqual({ copiedSkills: ['officecli'], skillPaths: initial.skillPaths })
    await expect(readFile(updated.skillPaths[0], 'utf8')).resolves.toBe('# Updated Skill\n')
  })

  it('keeps the previous directory when the new Skill fails verification', async () => {
    const fixture = await createFixture()
    const initial = await fixture.manager().reconcile()
    const replacement = await createSkill(fixture.runtimeRoot, {
      directory: 'officecli',
      content: '# Updated Skill\n'
    })
    await expect(
      fixture
        .manager({
          bundledSkills: [{ ...replacement, sha256: 'a'.repeat(64) }]
        })
        .reconcile()
    ).rejects.toThrow('digest does not match')
    await expect(readFile(initial.skillPaths[0], 'utf8')).resolves.toBe(fixture.skill)
  })

  it('never replaces an unmarked user directory in the managed namespace', async () => {
    const fixture = await createFixture()
    const userDirectory = join(fixture.codexHome, 'skills', 'daswork-primary-runtime')
    await mkdir(userDirectory, { recursive: true })
    await writeFile(join(userDirectory, 'SKILL.md'), '# User-owned')

    await expect(fixture.manager().reconcile()).rejects.toThrow(
      'refuses to replace an unowned Codex skills directory'
    )
    await expect(readFile(join(userDirectory, 'SKILL.md'), 'utf8')).resolves.toBe('# User-owned')
  })

  it('removes its owned managed namespace when the active Runtime declares no skills', async () => {
    const fixture = await createFixture()
    await fixture.manager().reconcile()

    await fixture.manager({ bundledSkills: [] }).reconcile()

    await expect(
      readdir(join(fixture.codexHome, 'skills', 'daswork-primary-runtime'))
    ).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('does not remove an unmarked user namespace when the active Runtime declares no skills', async () => {
    const fixture = await createFixture()
    const userDirectory = join(fixture.codexHome, 'skills', 'daswork-primary-runtime')
    await mkdir(userDirectory, { recursive: true })
    await writeFile(join(userDirectory, 'SKILL.md'), '# User-owned')

    await expect(fixture.manager({ bundledSkills: [] }).reconcile()).rejects.toThrow(
      'refuses to replace an unowned Codex skills directory'
    )
    await expect(readFile(join(userDirectory, 'SKILL.md'), 'utf8')).resolves.toBe('# User-owned')
  })
})

async function createFixture(): Promise<{
  codexHome: string
  runtimeRoot: string
  skill: string
  manager(overrides?: {
    bundledSkills?: Array<{ path: string; sha256: string; sizeBytes: number }>
  }): RuntimeOwnedSkillManager
}> {
  const root = await mkdtemp(join(tmpdir(), 'daswork-runtime-owned-skills-'))
  directories.push(root)
  const codexHome = join(root, 'codex-home')
  const runtimeRoot = join(root, 'runtime')
  const skill = '# Runtime-owned OfficeCLI\n'
  await mkdir(join(codexHome, 'skills'), { recursive: true })
  const bundledSkill = await createSkill(runtimeRoot, {
    directory: 'officecli',
    content: skill
  })
  return {
    codexHome,
    runtimeRoot,
    skill,
    manager: (overrides = {}) =>
      new RuntimeOwnedSkillManager({
        codexHome,
        runtimeRoot,
        bundleVersion: 'test-v1',
        manifest: {
          bundledSkills: overrides.bundledSkills ?? [bundledSkill]
        }
      })
  }
}

async function createSkill(
  runtimeRoot: string,
  input: { directory: string; content: string }
): Promise<{ path: string; sha256: string; sizeBytes: number }> {
  const relativeSkillPath = `skills/${input.directory}/SKILL.md`
  const skillPath = join(runtimeRoot, relativeSkillPath)
  await mkdir(join(skillPath, '..'), { recursive: true })
  await writeFile(skillPath, input.content)
  return {
    path: relativeSkillPath,
    sizeBytes: Buffer.byteLength(input.content),
    sha256: createHash('sha256').update(input.content).digest('hex')
  }
}
