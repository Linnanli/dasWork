import { parse, type Expression, type Node, type MemberExpression } from 'acorn'
import { BrowserOperationError } from './operation'

// Only the syntax tree is sent as CDP data. Neither Main nor the web page
// compiles source supplied by a caller. Keep the parser out of the page world.
export function parseQuery(expression: string, arg: unknown): Expression {
  try {
    const [first, ...rest] = parse('(' + expression + '\n)', { ecmaVersion: 2022 }).body
    if (rest.length || first?.type !== 'ExpressionStatement') throw new Error()
    let hasBigInt = false
    // Acorn retains the bigint marker on literals. Convert only syntax-tree
    // values for CDP transport. The separate argument must remain valid JSON.
    const encode = (input: unknown, syntax: boolean): string =>
      JSON.stringify(input, (_key, value) => {
        if (syntax && typeof value === 'bigint') {
          hasBigInt = true
          return String(value)
        }
        if (
          typeof value === 'bigint' ||
          value instanceof RegExp ||
          typeof value === 'function' ||
          typeof value === 'symbol' ||
          (typeof value === 'number' && !Number.isFinite(value))
        )
          throw new Error()
        return value
      })
    const encoded = encode(first.expression, true)
    const argLength = encode({ arg }, false).length
    if (encoded.length + argLength + (arg === undefined ? 7 : 8) > 100000)
      throw new BrowserOperationError('read_limit')
    return hasBigInt ? JSON.parse(encoded) : first.expression
  } catch (error) {
    if (error instanceof BrowserOperationError) throw error
    throw new BrowserOperationError(
      'invalid_expression: expected an expression and a JSON argument.'
    )
  }
}

export type QueryScope = {
  doc: Document
  elements: Element[]
  all: boolean
  arg: unknown
  remainingMs: number
  sensitive(el: Element): boolean
  text(el: Element, rendered?: boolean): string
  attribute(el: Element, key: string): string | null
  selectorPattern: string
}

// Serialized into the isolated world alongside elementOperation. No reflective
// calls on page objects. Only explicit reads and pure built-ins are reachable.
export function readQuery(tree: Expression, scope: QueryScope): string {
  const fail = (code = 'readonly_violation'): never => {
    throw new Error(code)
  }
  const deadline = performance.now() + scope.remainingMs
  let steps = 50000
  let space = 500000
  const charge = (size = 1): void => {
    if (performance.now() >= deadline) fail('condition_unmet')
    if (--steps < 0 || (space -= size) < 0) fail('read_limit')
  }
  const selector = new RegExp(scope.selectorPattern, 'iu')
  const nodes = new WeakSet<object>()
  const { doc, elements } = scope
  const wrap = (el: Element | null): Element | null => {
    if (el) {
      if (scope.sensitive(el) || el.matches('script,style,template,noscript,meta,link,head'))
        fail('user_required')
      nodes.add(el)
    }
    return el
  }
  const list = (items: ArrayLike<Element>): (Element | null)[] => {
    if (items.length > 10000) fail('read_limit')
    charge(items.length)
    return Array.from(items, wrap)
  }
  // These are local tokens, never live DOM objects that can be enumerated
  // through the generic JSON argument branch.
  const styles = new WeakMap<object, CSSStyleDeclaration>()
  const ranges = new WeakMap<object, Range>()
  const rangeRoots = new WeakMap<Range, Element>()
  const token = (source: CSSStyleDeclaration | Range): object => {
    const key = Object.create(null)
    if ('selectNodeContents' in source) ranges.set(key, source)
    else styles.set(key, source)
    return key
  }
  const styleValue = (style: CSSStyleDeclaration, key: string): string => {
    const name = key.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
    // Do not return arbitrary URL-bearing declarations, generated content
    // or site-defined variables (including values derived from attributes).
    if (
      !/^(?:display|visibility|position|opacity|color|background-color|text-align|font-(?:size|weight|style)|line-height|white-space|overflow(?:-[xy])?|pointer-events|width|height|(?:margin|padding)(?:-(?:top|bottom|left|right))?|gap|flex-direction|z-index)$/.test(
        name
      )
    )
      return fail()
    return style.getPropertyValue(name)
  }
  const rects = (source: Element | Range): object[] => {
    const list = source.getClientRects()
    charge(list.length)
    return Array.from(list, (rect) => rect.toJSON())
  }
  const privateRoot = (el: Element): Element => {
    const excluded =
      'script,style,noscript,template,head,input,textarea,select,[contenteditable],[role=textbox]'
    if (
      el.getRootNode() !== doc ||
      scope.sensitive(el) ||
      el.closest(excluded) ||
      el.querySelector(excluded) ||
      el.textContent !== scope.text(el)
    )
      return fail('user_required')
    return el
  }
  const selections = new WeakMap<object, Range[]>()
  const selection = (): object | null => {
    const live = doc.getSelection()
    if (!live) return null
    if (doc.activeElement?.closest('input,textarea,select,[contenteditable],[role=textbox]'))
      return fail('user_required')
    const snapshots: Range[] = []
    for (let i = 0; i < live.rangeCount; i++) {
      charge()
      const range = live.getRangeAt(i).cloneRange()
      const node = range.commonAncestorContainer
      const el = node.nodeType === 1 ? (node as Element) : node.parentElement
      if (!el) return fail('user_required')
      rangeRoots.set(range, privateRoot(el))
      snapshots.push(range)
    }
    const key = Object.create(null)
    selections.set(key, snapshots)
    return key
  }
  // A page selection can refer to a focused control. Only read the checked copies.
  const selectedText = (copies: Range[]): string => copies.map((r) => r.toString()).join('')
  const rangeCall = (range: Range, key: string, arg: unknown, offset: unknown): unknown => {
    if (key === 'selectNodeContents') {
      if (!isElement(arg)) return fail()
      range.selectNodeContents(privateRoot(arg))
      rangeRoots.set(range, arg)
      return undefined
    }
    if (key === 'intersectsNode') return isElement(arg) && range.intersectsNode(arg)
    if (key === 'compareBoundaryPoints') {
      const other = offset && typeof offset === 'object' ? ranges.get(offset) : undefined
      if (!other || typeof arg !== 'number') return fail()
      return range.compareBoundaryPoints(arg, other)
    }
    // Moving an endpoint outside the validated subtree could include text
    // from unrelated controls. Only adjust private ranges inside that root.
    if (
      key === 'setStart' ||
      key === 'setEnd' ||
      key === 'comparePoint' ||
      key === 'isPointInRange'
    ) {
      if (!isElement(arg) || !rangeRoots.get(range)?.contains(arg)) return fail('user_required')
      if (typeof offset !== 'number' || !Number.isSafeInteger(offset) || offset < 0) return fail()
      return range[key](arg, offset)
    }
    if (key === 'toString') return range.toString()
    if (key === 'getBoundingClientRect') return range.getBoundingClientRect().toJSON()
    if (key === 'getClientRects') return rects(range)
    return fail()
  }
  const root = new Map<string, unknown>([
    ['document', doc],
    ['arg', scope.arg],
    ['undefined', undefined]
  ])
  if (scope.all) root.set('elements', list(elements))
  else if (elements.length) root.set('element', wrap(elements[0]))
  const isElement = (v: unknown): v is Element => !!v && typeof v === 'object' && nodes.has(v)
  const scalar = (v: unknown): string | number | boolean | null | undefined => {
    if (
      v === null ||
      v === undefined ||
      typeof v === 'string' ||
      typeof v === 'boolean' ||
      typeof v === 'number'
    )
      return v
    return fail()
  }
  const field = (obj: unknown, key: string): unknown => {
    if (['__proto__', 'constructor', 'prototype'].includes(key)) return fail()
    if (obj && typeof obj === 'object') {
      const copies = selections.get(obj)
      if (copies) {
        if (key === 'rangeCount') return copies.length
        if (key === 'isCollapsed') return copies.every((r) => r.collapsed)
        return fail()
      }
      const style = styles.get(obj)
      if (style) return styleValue(style, key)
      const range = ranges.get(obj)
      if (range) {
        if (key === 'collapsed' || key === 'startOffset' || key === 'endOffset') return range[key]
        return fail()
      }
    }
    if (obj === doc) {
      switch (key) {
        case 'title':
          return doc.title
        case 'body':
          return wrap(doc.body)
        case 'documentElement':
          return wrap(doc.documentElement)
        case 'readyState':
          return doc.readyState
        default:
          return fail()
      }
    }
    if (isElement(obj)) {
      switch (key) {
        case 'innerText':
        case 'textContent':
          return scope.text(obj, key === 'innerText')
        case 'children':
          return list(obj.children)
        case 'firstElementChild':
        case 'lastElementChild':
        case 'parentElement':
        case 'previousElementSibling':
        case 'nextElementSibling':
          return wrap(obj[key])
        case 'value':
          return obj.matches('input,textarea,select') ? (obj as HTMLInputElement).value : fail()
        case 'checked':
          return obj.matches('input') && (obj as HTMLInputElement).checked
        case 'disabled':
          return obj.matches(':disabled')
        case 'tagName':
        case 'localName':
        case 'childElementCount':
          return obj[key]
        case 'style':
          return 'style' in obj ? token((obj as HTMLElement).style) : fail()
        case 'clientHeight':
        case 'clientWidth':
        case 'scrollHeight':
        case 'scrollWidth':
        case 'scrollTop':
        case 'scrollLeft':
          return obj[key]
        case 'href':
        case 'src': {
          const link = scope.attribute(obj, key)
          return link === null ? '' : new URL(link, doc.baseURI).href
        }
        case 'className':
          return obj.getAttribute('class') ?? ''
        case 'id':
          return obj.id
        default:
          return fail()
      }
    }
    if (typeof obj === 'string' || Array.isArray(obj)) {
      if (key === 'length') return obj.length
      if (/^\d+$/.test(key)) return obj[Number(key)]
      return fail()
    }
    if (obj && typeof obj === 'object')
      return Object.hasOwn(obj, key) ? (obj as Record<string, unknown>)[key] : undefined
    return fail('query_failed')
  }
  type Env = Map<string, unknown>
  const run = (expr: Node, env: Env): unknown => {
    charge()
    const result = visit(expr as Expression, env)
    if (typeof result === 'string') charge(result.length)
    return result
  }
  // An optional chain short-circuits through following calls and fields,
  // but not through parentheses or a new chain.
  const absent = Symbol()
  const member = (expr: MemberExpression, env: Env): [unknown, string] => {
    const obj = run(expr.object, env)
    if (obj === absent || (expr.optional && obj == null)) return [absent, '']
    const key = expr.computed
      ? scalar(run(expr.property, env))
      : expr.property.type === 'Identifier'
        ? expr.property.name
        : fail()
    return [obj, String(key)]
  }
  const apply = (
    fn: Extract<Expression, { type: 'ArrowFunctionExpression' }>,
    env: Env,
    params: unknown[]
  ): unknown => {
    if (fn.async && fn !== tree) return fail()
    const child = new Map(env)
    fn.params.forEach((param, i) => {
      if (param.type !== 'Identifier') return fail()
      child.set(param.name, params[i])
    })
    const body = fn.body
    if (body.type !== 'BlockStatement') return run(body, child)
    for (const statement of body.body) {
      if (statement.type === 'ReturnStatement')
        return statement.argument ? run(statement.argument, child) : undefined
      // A range is private to this query. Selecting its contents does
      // not move the user's selection or change the document.
      if (
        statement.type === 'ExpressionStatement' &&
        statement.expression.type === 'CallExpression'
      ) {
        run(statement.expression, child)
        continue
      }
      if (statement.type !== 'VariableDeclaration' || statement.kind !== 'const') return fail()
      for (const binding of statement.declarations) {
        if (binding.id.type !== 'Identifier' || !binding.init) return fail()
        child.set(binding.id.name, run(binding.init, child))
      }
    }
    return undefined
  }
  const visit = (expr: Expression, env: Env): unknown => {
    switch (expr.type) {
      case 'Literal':
        return 'bigint' in expr ? BigInt(String(expr.value)) : expr.value
      case 'Identifier':
        return env.has(expr.name) ? env.get(expr.name) : fail()
      case 'ChainExpression': {
        const value = run(expr.expression, env)
        return value === absent ? undefined : value
      }
      case 'AwaitExpression':
        // This interpreter can produce only local values, no promises,
        // timers or I/O. Async callbacks are rejected by the array methods.
        return run(expr.argument, env)
      case 'MemberExpression': {
        const [obj, key] = member(expr, env)
        return obj === absent ? absent : field(obj, key)
      }
      case 'ObjectExpression': {
        const out: Record<string, unknown> = Object.create(null)
        for (const p of expr.properties) {
          if (p.type !== 'Property' || p.kind !== 'init' || p.computed || p.method) return fail()
          const key =
            p.key.type === 'Identifier'
              ? p.key.name
              : p.key.type === 'Literal'
                ? String(p.key.value)
                : fail()
          if (['__proto__', 'constructor', 'prototype'].includes(key)) return fail()
          out[key] = run(p.value, env)
        }
        return out
      }
      case 'ArrayExpression': {
        const values: unknown[] = []
        for (const item of expr.elements) {
          if (!item) return fail()
          if (item.type === 'SpreadElement') {
            const part = run(item.argument, env)
            if (!Array.isArray(part)) return fail()
            charge(part.length)
            for (const value of part) values.push(value)
          } else values.push(run(item, env))
        }
        return values
      }
      case 'UnaryExpression': {
        const operand = run(expr.argument, env)
        if (typeof operand === 'bigint' && expr.operator === '-') return -operand
        const a = scalar(operand)
        switch (expr.operator) {
          case '!':
            return !a
          case '+':
            return Number(a)
          case '-':
            return -Number(a)
          case 'typeof':
            return typeof a
          default:
            return fail()
        }
      }
      case 'BinaryExpression': {
        const a = scalar(run(expr.left, env)),
          b = scalar(run(expr.right, env))
        switch (expr.operator) {
          case '+':
            return typeof a === 'string' || typeof b === 'string'
              ? String(a) + String(b)
              : Number(a) + Number(b)
          case '-':
            return Number(a) - Number(b)
          case '*':
            return Number(a) * Number(b)
          case '/':
            return Number(a) / Number(b)
          case '%':
            return Number(a) % Number(b)
          case '===':
            return a === b
          case '!==':
            return a !== b
          case '>':
            return a! > b!
          case '>=':
            return a! >= b!
          case '<':
            return a! < b!
          case '<=':
            return a! <= b!
          default:
            return fail()
        }
      }
      case 'ConditionalExpression':
        return run(run(expr.test, env) ? expr.consequent : expr.alternate, env)
      case 'LogicalExpression': {
        const left = run(expr.left, env)
        if (expr.operator === '&&') return left && run(expr.right, env)
        if (expr.operator === '||') return left || run(expr.right, env)
        return left ?? run(expr.right, env)
      }
      case 'CallExpression': {
        const args = expr.arguments
        const get = (index: number): unknown => (args[index] ? run(args[index], env) : undefined)
        if (expr.callee.type === 'Identifier') {
          if (expr.callee.name === 'getSelection' && !args.length) return selection()
          if (expr.callee.name === 'getComputedStyle') {
            const el = get(0)
            if (!isElement(el) || args.length !== 1) return fail()
            return token(getComputedStyle(el))
          }
          const a = scalar(get(0))
          switch (expr.callee.name) {
            case 'Number':
              return Number(a)
            case 'String':
              return String(a)
            case 'Boolean':
              return Boolean(a)
            case 'parseInt':
              return parseInt(String(a), Number(scalar(get(1))))
            case 'parseFloat':
              return parseFloat(String(a))
            default:
              return fail()
          }
        }
        if (expr.callee.type !== 'MemberExpression') return fail()
        const callee = expr.callee
        const from =
          callee.object.type === 'Identifier' &&
          callee.object.name === 'Array' &&
          !callee.computed &&
          callee.property.type === 'Identifier' &&
          callee.property.name === 'from'
        const [obj, key] = from ? ([get(0), 'map'] as const) : member(callee, env)
        if (from && !Array.isArray(obj)) return fail()
        if (obj === absent) return absent
        if (obj && typeof obj === 'object') {
          const copies = selections.get(obj)
          if (copies) {
            if (key === 'toString' && !args.length) return selectedText(copies)
            if (key !== 'getRangeAt' || args.length !== 1) return fail()
            const i = get(0)
            if (typeof i !== 'number' || !Number.isInteger(i) || !copies[i]) return fail()
            const range = copies[i].cloneRange()
            rangeRoots.set(range, rangeRoots.get(copies[i])!)
            return token(range)
          }
          const style = styles.get(obj)
          if (style)
            return key === 'getPropertyValue' ? styleValue(style, String(scalar(get(0)))) : fail()
          const range = ranges.get(obj)
          if (range) return rangeCall(range, key, get(0), get(1))
        }
        if (isElement(obj) || obj === doc) {
          if (obj === doc && key === 'getSelection' && !args.length) return selection()
          if (key === 'createRange' && obj === doc) return token(doc.createRange())
          if (key === 'getClientRects' && isElement(obj)) return rects(obj)
          const target = obj as Document | Element
          if (key === 'getBoundingClientRect' && isElement(obj))
            return obj.getBoundingClientRect().toJSON()
          const name = String(scalar(get(0)))
          if (key === 'getAttribute' && isElement(obj)) return scope.attribute(obj, name)
          if (key === 'getElementById' && obj === doc) return wrap(doc.getElementById(name))
          if (!name || name.length > 512 || selector.test(name)) return fail()
          switch (key) {
            case 'getElementsByTagName':
              return list(target.getElementsByTagName(name))
            case 'getElementsByClassName':
              return list(target.getElementsByClassName(name))
            case 'getElementsByName':
              return obj === doc ? list(doc.getElementsByName(name)) : fail()
            case 'querySelector':
              return wrap(target.querySelector(name))
            case 'querySelectorAll':
              return list(target.querySelectorAll(name))
            case 'closest':
              return isElement(obj) ? wrap(obj.closest(name)) : fail()
            case 'matches':
              return isElement(obj) ? obj.matches(name) : fail()
            default:
              return fail()
          }
        }
        if (Array.isArray(obj) || typeof obj === 'string') {
          if (key === 'at') return obj.at(Number(scalar(get(0))))
          if (key === 'slice')
            return obj.slice(
              Number(scalar(get(0))),
              args.length > 1 ? Number(scalar(get(1))) : undefined
            )
        }
        if (typeof obj === 'string') {
          switch (key) {
            case 'trim':
              return obj.trim()
            case 'toUpperCase':
              return obj.toUpperCase()
            case 'toLowerCase':
              return obj.toLowerCase()
            case 'includes':
            case 'startsWith':
            case 'endsWith':
              return obj[key](String(scalar(get(0))))
            default:
              return fail()
          }
        }
        if (!Array.isArray(obj)) return fail()
        if (from && args.length === 1) return obj
        const fn = args[from ? 1 : 0]
        if (fn?.type !== 'ArrowFunctionExpression' || fn.async) return fail()
        const callback = (...params: unknown[]): unknown => apply(fn, env, params)
        charge(obj.length)
        switch (key) {
          case 'map':
            return obj.map(callback)
          case 'filter':
            return obj.filter(callback)
          case 'find':
            return obj.find(callback)
          case 'some':
            return obj.some(callback)
          case 'every':
            return obj.every(callback)
          case 'reduce':
            return args.length > 1 ? obj.reduce(callback, get(1)) : obj.reduce(callback)
          default:
            return fail()
        }
      }
      default:
        return fail()
    }
  }

  // Bound the projection before stringifying, including repeated subtrees.
  const seen = new WeakSet<object>()
  const project = (value: unknown, depth: number): unknown => {
    if (typeof value === 'bigint') return project(String(value), depth)
    if (typeof value === 'string') {
      charge(Math.min(value.length, 200000))
      return value.length > 200000 ? value.slice(0, 200000) + '[Truncated]' : value
    }
    charge()
    if (!value || typeof value !== 'object') return value
    if (depth > 8) return '[MaxDepth]'
    if (seen.has(value)) return '[Circular]'
    seen.add(value)
    if (isElement(value))
      return project(
        { id: value.id, tagName: value.tagName, textContent: scope.text(value) },
        depth
      )
    const copies = selections.get(value)
    if (copies)
      return project(
        {
          rangeCount: copies.length,
          isCollapsed: copies.every((r) => r.collapsed),
          text: selectedText(copies)
        },
        depth
      )
    const range = ranges.get(value)
    if (range)
      return project(
        {
          collapsed: range.collapsed,
          startOffset: range.startOffset,
          endOffset: range.endOffset,
          text: range.toString()
        },
        depth
      )
    if (styles.has(value)) return fail()
    if (value === doc) return project({ title: doc.title }, depth)
    if (Array.isArray(value)) return value.slice(0, 2000).map((v) => project(v, depth + 1))
    const out: Record<string, unknown> = Object.create(null)
    for (const key of Object.keys(value).slice(0, 200)) {
      charge(key.length)
      out[key] = project((value as Record<string, unknown>)[key], depth + 1)
    }
    return out
  }
  const result =
    tree.type === 'ArrowFunctionExpression'
      ? apply(
          tree,
          root,
          scope.all
            ? [root.get('elements'), scope.arg]
            : elements.length
              ? [root.get('element'), scope.arg]
              : [scope.arg]
        )
      : run(tree, root)
  const text = JSON.stringify(project(result, 0)) ?? 'null'
  // Preserve valid JSON even when several individually bounded strings
  // or escaped control characters exhaust the overall response budget.
  if (text.length > 500000) return fail('read_limit')
  return text
}
