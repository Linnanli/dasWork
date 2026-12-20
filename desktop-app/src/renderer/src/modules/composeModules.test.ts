import { describe, it, expect, vi } from 'vitest'
import { composeModules, type DesktopModule } from './composeModules'

const review: DesktopModule = {
  id: 'review',
  panel: { kind: 'review', render: () => null },
  action: {
    label: 'review',
    menuLabel: 'Review',
    icon: () => null,
    target: { type: 'review' },
    shortcut: 'R'
  }
}
describe('built-in contributions', () => {
  it('validates prerequisites in bundle order without keeping partial actions', () => {
    const skipped = vi.fn()
    const modules = composeModules(
      [
        { ...review, id: 'early', requires: ['file'] },
        review,
        { ...review, id: 'duplicate-panel' },
        { id: 'overlap', action: { ...review.action!, shortcut: 'r' } },
        { id: 'file', requires: ['review'], panel: { kind: 'file', render: () => null } },
        { id: 'file', panel: { kind: 'other', render: () => null } }
      ],
      skipped
    )
    expect(Array.from(modules.panels.keys())).toEqual(['review', 'file'])
    expect(modules.actions).toEqual([review.action])
    expect(modules.shortcuts.get('r')).toBe(review.action)
    expect(skipped.mock.calls).toEqual([
      ['early', 'missing_dependency'],
      ['duplicate-panel', 'duplicate_registration'],
      ['overlap', 'duplicate_registration'],
      ['file', 'duplicate_registration']
    ])
  })
})
