import data from 'emojibase-data/zh/compact.json'

export type ProjectEmoji = {
  glyph: string
  label: string
  group: number
  keywords: string
}

// The bundled data can be newer than Chromium's Unicode tables. Leave
// unrecognized emoji out of the grid while still allowing direct paste.
const recognizedEmoji = new RegExp('^\\p{RGI_Emoji}$', 'v')
export const projectEmoji: ProjectEmoji[] = data.flatMap(({ group, unicode, label, tags }) =>
  group === undefined || group === 2 || !recognizedEmoji.test(unicode)
    ? []
    : [
        {
          group,
          glyph: unicode,
          label,
          keywords: [label, ...(tags ?? [])].join(' ').toLowerCase()
        }
      ]
)
