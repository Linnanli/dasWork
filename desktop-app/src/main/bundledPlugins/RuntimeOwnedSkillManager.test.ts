import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, realpath, rm, writeFile } from 'node:fs/promises'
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
  it('replaces an old managed Skill with a new entry and its support files', async () => {
    const fixture = await createFixture()
    const initial = await fixture.manager().reconcile()
    const entry = await createSkillFile(fixture.runtimeRoot, 'pdf/SKILL.md', '# PDF Skill\n')
    const script = await createSkillFile(
      fixture.runtimeRoot,
      'pdf/scripts/ocr.py',
      'print("OCR")\n'
    )
    const updated = await fixture.manager({ bundledSkills: [entry, script] }).reconcile()
    const directory = join(fixture.codexHome, 'skills', 'daswork-primary-runtime', 'pdf')
    expect(updated).toEqual({ copiedSkills: ['pdf'], skillPaths: [join(directory, 'SKILL.md')] })
    await expect(readFile(join(directory, 'scripts', 'ocr.py'), 'utf8')).resolves.toBe(
      'print("OCR")\n'
    )
    await expect(readFile(initial.skillPaths[0])).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('keeps the previous directory when the new Skill fails verification', async () => {
    const fixture = await createFixture()
    const initial = await fixture.manager().reconcile()
    const replacement = await createSkillFile(fixture.runtimeRoot, 'pdf/SKILL.md', '# PDF Skill\n')
    const script = await createSkillFile(
      fixture.runtimeRoot,
      'pdf/scripts/ocr.py',
      'print("OCR")\n'
    )
    await expect(
      fixture
        .manager({
          bundledSkills: [replacement, { ...script, sha256: 'a'.repeat(64) }]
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
  const root = await realpath(await mkdtemp(join(tmpdir(), 'daswork-runtime-owned-skills-')))
  directories.push(root)
  const codexHome = join(root, 'codex-home')
  const runtimeRoot = join(root, 'runtime')
  const skill = '# Runtime-owned Office Skill\n'
  await mkdir(join(codexHome, 'skills'), { recursive: true })
  const bundledSkill = await createSkillFile(runtimeRoot, 'office/SKILL.md', skill)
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

async function createSkillFile(
  runtimeRoot: string,
  relativeFile: string,
  content: string
): Promise<{ path: string; sha256: string; sizeBytes: number }> {
  const relativeSkillPath = `skills/${relativeFile}`
  const skillPath = join(runtimeRoot, relativeSkillPath)
  await mkdir(join(skillPath, '..'), { recursive: true })
  await writeFile(skillPath, content)
  return {
    path: relativeSkillPath,
    sizeBytes: Buffer.byteLength(content),
    sha256: createHash('sha256').update(content).digest('hex')
  }
}
