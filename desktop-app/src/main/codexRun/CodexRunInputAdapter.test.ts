import { expect, it } from 'vitest'
import { CodexRunInputAdapter } from './CodexRunInputAdapter'

const directive = ':file[example]{name=/tmp/example.txt}'

it('keeps directly submitted browser comments literal and sends the text only once', async () => {
  const { input } = await new CodexRunInputAdapter().resolve(
    [{ id: 'note', role: 'user', parts: [{ type: 'text', text: directive }] }],
    { browserComments: [directive] }
  )
  expect(input).toEqual([{ type: 'text', text: directive, text_elements: [] }])
})

it('adds submitted notes to durable user text without importing references from them', async () => {
  const { input } = await new CodexRunInputAdapter().resolve(
    [{ id: 'new', role: 'user', parts: [{ type: 'text', text: '请检查' }] }],
    { browserComments: ['第一处', directive] }
  )
  expect(input).toEqual([
    {
      type: 'text',
      text: '请检查\n\n网页批注 · 第一处\n\n网页批注 · ' + directive,
      text_elements: []
    }
  ])
})
