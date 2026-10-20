// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { workbenchSkillsReader } from './WorkbenchSkills'

describe('account workbench skill settings', () => {
  it('keeps the native default for an empty bundled skill setting', async () => {
    const readConfigForManagement = vi
      .fn()
      .mockResolvedValue({ config: { skills: { bundled: {} } } })
    const read = workbenchSkillsReader('/account/codex', { readConfigForManagement })
    expect(await read('/repo', new AbortController().signal)).toEqual({
      extraRoots: ['/account/codex/skills'],
      settings: { bundled: { enabled: true } }
    })
  })

  it('reads fresh enablement for each turn and copies only skill settings', async () => {
    const readConfigForManagement = vi
      .fn()
      .mockResolvedValueOnce({
        config: {
          model_provider: 'must-not-copy',
          mcp_servers: { secret: { env: { KEY: 'must-not-copy' } } },
          skills: {
            include_instructions: true,
            config: [{ path: '/account/codex/skills/demo/SKILL.md', enabled: true }],
            unrelated: 'must-not-copy'
          }
        }
      })
      .mockResolvedValueOnce({
        config: {
          skills: { config: [{ path: '/account/codex/skills/demo/SKILL.md', enabled: false }] }
        }
      })
    const read = workbenchSkillsReader('/account/codex', { readConfigForManagement })
    const signal = new AbortController().signal
    expect(await read('/repo', signal)).toEqual({
      extraRoots: ['/account/codex/skills'],
      settings: {
        include_instructions: true,
        config: [{ path: '/account/codex/skills/demo/SKILL.md', enabled: true }]
      }
    })
    expect(await read('/repo', signal)).toEqual({
      extraRoots: ['/account/codex/skills'],
      settings: { config: [{ path: '/account/codex/skills/demo/SKILL.md', enabled: false }] }
    })
    expect(readConfigForManagement).toHaveBeenLastCalledWith({ cwd: '/repo' }, { signal })
  })

  it('rejects invalid selectors and preserves catalog failures', async () => {
    const readConfigForManagement = vi
      .fn()
      .mockResolvedValueOnce({
        config: { skills: { config: [{ path: 'relative', enabled: false }] } }
      })
      .mockRejectedValueOnce(new Error('catalog unavailable'))
    const read = workbenchSkillsReader('/account/codex', { readConfigForManagement })
    const signal = new AbortController().signal
    await expect(read('/repo', signal)).rejects.toThrow()
    await expect(read('/repo', signal)).rejects.toThrow('catalog unavailable')
  })
})
