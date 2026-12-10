// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { workbenchSkillsFromConfig } from './WorkbenchSkills'

describe('account workbench skill settings', () => {
  it('keeps the native default for an empty bundled skill setting', () => {
    expect(workbenchSkillsFromConfig('/account/codex', { bundled: {} })).toEqual({
      extraRoots: ['/account/codex/skills'],
      settings: { bundled: { enabled: true } }
    })
  })

  it('projects only native skill settings', () => {
    expect(
      workbenchSkillsFromConfig('/account/codex', {
        include_instructions: true,
        config: [{ path: '/account/codex/skills/demo/SKILL.md', enabled: true }],
        unrelated: 'must-not-copy'
      })
    ).toEqual({
      extraRoots: ['/account/codex/skills'],
      settings: {
        include_instructions: true,
        config: [{ path: '/account/codex/skills/demo/SKILL.md', enabled: true }]
      }
    })
  })

  it('rejects invalid skill selectors', () => {
    expect(() =>
      workbenchSkillsFromConfig('/account/codex', {
        config: [{ path: 'relative', enabled: false }]
      })
    ).toThrow()
  })
})
