// OpenCode plugin-browser/src/rpc.ts, adapted to DasWork's structured tool calls.
import { z } from 'zod'

export class BrowserOperationError extends Error {}

const phrase = z.string().trim().min(1).max(256)
// A CSS attribute comparison could otherwise turn count/visibility into a
// value oracle for a password, a hidden form field or an event handler.
const selector = z
  .string()
  .trim()
  .min(1)
  .max(512)
  .refine(
    (s) => !/(?:\[[^\]]*\\|\[\s*(?:value|srcdoc|on\w+|data-(?:token|secret|password))\b)/iu.test(s)
  )
const coordinate = z.number().int().min(0).max(32767)
const point = z.strictObject({ x: coordinate, y: coordinate })
const match = z
  .strictObject({
    css: selector.optional(),
    scope: selector.optional().describe('CSS container to search inside.'),
    role: phrase.optional(),
    name: phrase.optional(),
    text: phrase.optional(),
    label: phrase.optional(),
    placeholder: phrase.optional(),
    testId: phrase.optional(),
    exact: z.boolean().optional(),
    hasText: phrase.optional(),
    hasNotText: phrase.optional(),
    visible: z.boolean().optional(),
    nth: z
      .number()
      .int()
      .min(-1)
      .max(9999)
      .optional()
      .describe('Zero-based. -1 selects the last match.')
  })
  .refine(
    (l) =>
      !!(l.css || l.role || l.text || l.label || l.placeholder || l.testId) && (!l.name || !!l.role)
  )

const locator = match.safeExtend({
  steps: z
    .array(
      z.strictObject({
        method: z.enum(['and', 'or', 'has', 'hasNot', 'find']),
        locator: match
      })
    )
    .min(1)
    .max(8)
    .optional()
    .describe(
      'Combine in document order or filter by descendants. find searches within prior matches.'
    )
})

const option = z.union([
  z.string().max(1024),
  z.strictObject({ value: z.string().max(1024) }),
  z.strictObject({ label: phrase }),
  z.strictObject({ index: z.number().int().min(0).max(9999) })
])

// No host accelerators, clipboard shortcuts or arbitrary virtual key codes.
const key = z
  .string()
  .max(48)
  .regex(
    /^(?:(?:Shift\+(?!Delete))?(?:[ -~]|Enter|Tab|Backspace|Delete|Arrow(?:Left|Right|Up|Down)|Home|End|PageUp|PageDown|Space)|Escape|(?:Control|Meta|ControlOrMeta)\+[aA])$/u
  )

const targets = ['ref', 'locator', 'frame']
const coords = ['x', 'y']
const pointer = [...targets, ...coords]
const argumentsFor = {
  snapshot: ['text', 'depth', 'interactive'],
  wait: ['locator', 'frame', 'state', 'url', 'loadState', 'delayMs'],
  read: [...pointer, 'property', 'attribute', 'includeNonInteractable'],
  click: [...pointer, 'button', 'modifiers'],
  double_click: [...pointer, 'modifiers'],
  hover: targets,
  move: coords,
  drag: ['path'],
  scroll: [...pointer, 'deltaX', 'deltaY'],
  append: [...targets, 'text'],
  fill: [...targets, 'text'],
  check: targets,
  uncheck: targets,
  select: [...targets, 'values'],
  type: [...targets, 'text'],
  keypress: [...targets, 'key'],
  screenshot: [...pointer, 'clip', 'fullPage', 'includeNonInteractable']
}

export const browserOperation = z
  .strictObject({
    action: z.enum(
      Object.keys(argumentsFor) as [keyof typeof argumentsFor, ...(keyof typeof argumentsFor)[]]
    ),
    ref: z
      .string()
      .regex(/^@?e[1-9][0-9]{0,14}$/u)
      .optional()
      .describe('Element from the latest snapshot. Use one of ref, locator, or x+y.'),
    locator: locator
      .optional()
      .describe(
        'Match one element for actions. Use read count/allTextContents to inspect multiple matches.'
      ),
    frame: z
      .array(selector)
      .min(1)
      .max(8)
      .optional()
      .describe('Same-origin iframe CSS path, outermost first, with a locator.'),
    text: z
      .string()
      .max(10000)
      .optional()
      .describe('Text to append, fill or type. Optional snapshot filter.'),
    depth: z.number().int().min(1).max(100).optional(),
    interactive: z.boolean().optional(),
    property: z
      .enum([
        'innerText',
        'textContent',
        'allTextContents',
        'count',
        'attribute',
        'isVisible',
        'isEnabled',
        'value',
        'info'
      ])
      .optional(),
    attribute: z
      .string()
      .max(80)
      .regex(
        /^(?:href|src|alt|title|id|class|name|placeholder|type|role|for|aria-[a-z-]+|data-testid|datetime|target|rel|download|checked|disabled|selected|readonly|required|multiple|tabindex|dir|lang)$/iu
      )
      .optional(),
    values: z.array(option).max(100).optional(),
    key: key
      .optional()
      .describe('Single key, Shift+key, or ControlOrMeta+A. No system or clipboard shortcuts.'),
    x: coordinate.optional(),
    y: coordinate.optional(),
    includeNonInteractable: z
      .boolean()
      .optional()
      .describe('With x+y, read info or screenshot also highlights non-interactive targets.'),
    button: z.enum(['left', 'right', 'middle']).optional(),
    modifiers: z
      .array(z.enum(['Alt', 'Control', 'Meta', 'Shift', 'ControlOrMeta']))
      .max(4)
      .optional(),
    path: z.array(point).min(2).max(256).optional(),
    deltaX: z.number().int().min(-100000).max(100000).optional(),
    deltaY: z.number().int().min(-100000).max(100000).optional(),
    waitFor: phrase.optional().describe('Wait for visible page text before the action.'),
    state: z
      .enum(['attached', 'detached', 'hidden', 'visible'])
      .optional()
      .describe('Locator wait, defaults to visible.'),
    url: z.string().url().max(32768).optional().describe('Wait for an exact URL.'),
    loadState: z.enum(['load', 'domcontentloaded', 'networkidle']).optional(),
    delayMs: z.number().int().min(1).max(25000).optional(),
    timeoutMs: z.number().int().min(1).max(25000).optional(),
    clip: point
      .extend({
        width: z.number().int().min(1).max(32767),
        height: z.number().int().min(1).max(32767)
      })
      .optional(),
    fullPage: z.boolean().optional()
  })
  .refine((o) => {
    const allowed = argumentsFor[o.action]
    if (
      Object.keys(o).some(
        (k) => !['action', 'waitFor', 'timeoutMs'].includes(k) && !allowed.includes(k)
      )
    )
      return false
    const element = !!(o.ref || o.locator)
    const atPoint = o.x !== undefined
    if (
      (o.ref && o.locator) ||
      (o.frame && !o.locator) ||
      (element && atPoint) ||
      atPoint !== (o.y !== undefined)
    )
      return false
    if (o.timeoutMs && !o.waitFor && o.action !== 'wait' && !o.locator) return false
    if (
      o.includeNonInteractable !== undefined &&
      (!atPoint || (o.property && o.property !== 'info'))
    )
      return false
    switch (o.action) {
      case 'snapshot':
        return true
      case 'wait':
        return (
          (!o.state || !!o.locator) &&
          [o.waitFor, o.locator, o.url, o.loadState, o.delayMs].filter(Boolean).length === 1 &&
          !(o.delayMs && o.timeoutMs && o.delayMs > o.timeoutMs)
        )
      case 'read':
        return (element || atPoint) && (o.property === 'attribute') === !!o.attribute
      case 'fill':
        return element && o.text !== undefined
      case 'append':
        return element && !!o.text
      case 'type':
        return !!o.text
      case 'keypress':
        return !!o.key
      case 'select':
        return element && !!o.values
      case 'hover':
      case 'check':
      case 'uncheck':
        return element
      case 'scroll':
        return o.deltaX || o.deltaY
          ? true
          : element && o.deltaX === undefined && o.deltaY === undefined
      case 'move':
        return atPoint
      case 'drag':
        return !!o.path
      case 'click':
      case 'double_click':
        return element || atPoint
      case 'screenshot':
        return [element, atPoint, o.fullPage, o.clip].filter(Boolean).length <= 1
    }
  })

export type Operation = z.infer<typeof browserOperation>
