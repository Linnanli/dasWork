import { expect, it } from 'vitest'
import { isSingleProjectEmoji } from '../../../shared/projects/projectDetails'
import { projectEmoji } from './projectEmojiCatalog'

it('offers distinct, saveable emoji in every picker group and searches Chinese tags', () => {
  const glyphs = projectEmoji.map(({ glyph }) => glyph)
  expect(new Set(projectEmoji.map(({ group }) => group))).toEqual(
    new Set([0, 1, 3, 4, 5, 6, 7, 8, 9])
  )
  expect(new Set(glyphs).size).toBe(glyphs.length)
  expect(glyphs.filter((glyph) => !isSingleProjectEmoji(glyph))).toEqual([])
  expect(projectEmoji.find(({ glyph }) => glyph === '🚀')?.keywords).toContain('太空')
})
