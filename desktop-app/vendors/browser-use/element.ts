import type { Expression } from 'acorn'
import type { readQuery } from './query'
import type { Operation } from './operation'

export type Point = { x: number; y: number }
export type Rect = Point & { width: number; height: number }
export type PointAnnotation = {
  point: Point
  boxes: Rect[]
  viewport: { width: number; height: number }
}
export type ElementRequest = Omit<Operation, 'action'> & {
  interceptChooser?: boolean
  entered?: boolean
  query?: {
    tree: Expression
    selectorPattern: string
    attributePattern: string
    remainingMs: number
  }
  typing?: 'focus' | 'continue' | 'last'
  action: Operation['action'] | 'readable' | 'capture' | 'actionable' | 'frame'
}
export type ElementResult =
  | string
  | boolean
  | { text: string }
  | { media: string; filename: string }
  | { error: string }
  | { point: Point }
  | { annotation: PointAnnotation }
  | { clip: Rect }

// This function is serialized into Chromium's isolated world. It must be
// self-contained and receive all untrusted input via CDP CallArgument.value.
export function elementOperation(
  this: Element | Window,
  op: ElementRequest,
  evaluate?: typeof readQuery
): ElementResult {
  // As in OpenCode's chromium.ts, a CSS selector belongs to a single tree.
  // Discover open roots once per search, and walk host boundaries for ancestry.
  const rootsOf = (doc: Document): Map<Document | ShadowRoot, NodeListOf<Element>> => {
    const roots = new Map<Document | ShadowRoot, NodeListOf<Element>>()
    const add = (root: Document | ShadowRoot): void => {
      roots.set(root, root.querySelectorAll('*'))
    }
    add(doc)
    for (const nodes of roots.values()) {
      for (const el of nodes) {
        if (el.shadowRoot?.nodeType === Node.DOCUMENT_FRAGMENT_NODE) add(el.shadowRoot)
      }
    }
    return roots
  }
  const treeOf = (el: Element): Document | ShadowRoot => el.getRootNode() as Document | ShadowRoot
  const outerHost = (el: Element): Element | null => {
    const root = treeOf(el)
    return root.nodeType === Node.DOCUMENT_FRAGMENT_NODE ? (root as ShadowRoot).host : null
  }
  const insideClosedRoot = (el: Element): boolean => {
    for (let node: Element | null = el; node; node = outerHost(node)) {
      const root = treeOf(node)
      if ('mode' in root && root.mode === 'closed') return true
    }
    return false
  }
  // A distributed node stays in the light DOM. Use its composed ancestry for
  // scope, enabled state and hit testing without visiting it a second time.
  const parentOf = (el: Element): Element | null =>
    el.assignedSlot ?? el.parentElement ?? outerHost(el)
  const closest = (el: Element | null, selector: string): Element | null => {
    for (let node = el; node; node = parentOf(node)) if (node.matches(selector)) return node
    return null
  }
  const focused = (doc: Document): Element | null => {
    let el = doc.activeElement
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
    return el
  }
  const hitAt = (doc: Document, x: number, y: number): Element | null => {
    let el = doc.elementFromPoint(x, y)
    while (el?.shadowRoot) {
      const child = el.shadowRoot.elementFromPoint(x, y)
      if (!child || child === el) break
      el = child
    }
    return el
  }
  const visible = (el: Element): boolean =>
    el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
    !!el.getClientRects().length
  const enabled = (el: Element): boolean =>
    !el.matches(':disabled') && !closest(el, '[inert],[aria-disabled=true]')
  const sensitive = (el: Element): boolean => {
    const field =
      closest(el, 'input,textarea,select,[contenteditable],[role=textbox]') ??
      el.closest('label')?.control
    if (!field) return false
    if (field.matches('input[type=password],input[type=file],input[type=hidden]')) return true
    const hint = [
      ...['autocomplete', 'name', 'id', 'placeholder', 'aria-label'].map((k) =>
        field.getAttribute(k)
      ),
      ...Array.from((field as HTMLInputElement).labels ?? [], (label) => label.innerText),
      ...(field.getAttribute('aria-labelledby')?.split(/\s+/) ?? []).map(
        (id) => treeOf(field).getElementById(id)?.innerText
      )
    ].join(' ')
    return /password|passcode|one.time.code|security.code|验证码|密码|cc-|webauthn|otp\b|card.?number|cv[vc]\b|api.?key|access.?token/i.test(
      hint
    )
  }
  if (op.action === 'capture') {
    const safe = (doc: Document, depth: number): boolean => {
      if (depth > 8) return false
      for (const root of rootsOf(doc).keys()) {
        for (const el of root.querySelectorAll(
          'input,textarea,select,[contenteditable],[role=textbox],iframe,frame'
        )) {
          if (!visible(el)) continue
          if (el.matches('iframe,frame')) {
            // The selected owner is checked separately in its own isolated world.
            if (el === this) continue
            const sub = (el as HTMLIFrameElement).contentDocument
            if (!sub || !safe(sub, depth + 1)) return false
          } else if (sensitive(el)) return false
        }
      }
      return true
    }
    return safe(document, 0)
  }

  const normalize = (s: string): string => s.replace(/\s+/g, ' ').trim()
  // Avoid exposing an inline script, a field's original contents or a
  // protected editor via a parent element, its name or a text filter.
  const textOf = (el: Element, rendered = false): string => {
    if (sensitive(el) || el.matches('script,style,noscript,template,head')) return ''
    if (
      Array.from(el.querySelectorAll('textarea,[contenteditable],[role=textbox]')).some(sensitive)
    )
      return ''
    if (rendered || el.querySelector('script,style,noscript,template,textarea'))
      return visible(el) ? ((el as HTMLElement).innerText ?? '') : ''
    return el.textContent ?? ''
  }
  const matches = (value: string | null | undefined, expected: string, exact = false): boolean =>
    value != null &&
    (exact
      ? normalize(value) === expected
      : normalize(value).toLowerCase().includes(expected.toLowerCase()))
  const label = (el: Element): string => {
    const ids = el.getAttribute('aria-labelledby')?.trim().split(/\s+/)
    return (
      ids?.map((id) => treeOf(el).getElementById(id)?.innerText).join(' ') ||
      el.getAttribute('aria-label') ||
      Array.from((el as HTMLInputElement).labels ?? [], (n) => n.innerText).join(' ')
    )
  }
  const role = (el: Element): string => {
    const explicit = el.getAttribute('role')
    if (explicit) return explicit.split(' ')[0]
    const tag = el.localName
    if (tag === 'a' && el.hasAttribute('href')) return 'link'
    if (tag === 'input') {
      const type = (el as HTMLInputElement).type
      if (['submit', 'button', 'reset', 'image'].includes(type)) return 'button'
      if (['checkbox', 'radio'].includes(type)) return type
      if (type === 'number') return 'spinbutton'
      if (type === 'range') return 'slider'
      if (['text', 'search', 'url', 'email', 'tel'].includes(type))
        return el.hasAttribute('list') ? 'combobox' : type === 'search' ? 'searchbox' : 'textbox'
      return ''
    }
    if (tag === 'select')
      return (el as HTMLSelectElement).multiple || (el as HTMLSelectElement).size > 1
        ? 'listbox'
        : 'combobox'
    if (/^h[1-6]$/.test(tag)) return 'heading'
    const implicit: Record<string, string> = {
      textarea: 'textbox',
      li: 'listitem',
      ol: 'list',
      ul: 'list',
      tr: 'row',
      th: 'columnheader',
      td: 'cell',
      nav: 'navigation',
      aside: 'complementary',
      header: 'banner',
      footer: 'contentinfo',
      hr: 'separator',
      progress: 'progressbar',
      output: 'status'
    }
    return implicit[tag] ?? tag
  }
  const name = (el: Element): string =>
    label(el) ||
    el.getAttribute('alt') ||
    (el.matches('input[type=button],input[type=submit],input[type=reset]')
      ? (el as HTMLInputElement).value
      : '') ||
    (!el.matches('input,textarea,select') && textOf(el)) ||
    el.getAttribute('title') ||
    el.getAttribute('placeholder') ||
    ''
  const error = (code: string): { error: string } => ({ error: code })
  const ambiguous = error('ambiguous_target')
  const missing = error('target_not_found')
  const handoff = error('user_required')
  const frames: HTMLIFrameElement[] = []
  // Snapshot refs are resolved in their own world. Reconstruct their path in
  // the top viewport and require a live same-origin parent at every level.
  let parent: Window = window
  while (!op.entered && parent !== parent.top) {
    const frame = parent.frameElement as HTMLIFrameElement | null
    if (
      !frame?.isConnected ||
      insideClosedRoot(frame) ||
      frame.contentDocument !== parent.document ||
      !frame.ownerDocument.defaultView
    )
      return error('stale_ref')
    frames.unshift(frame)
    parent = frame.ownerDocument.defaultView
  }
  if (op.action === 'frame') {
    const target = frames.at(-1)
    return target && frames.every(visible)
      ? { text: (target.title || target.name || document.title).slice(0, 160) }
      : error('frame_unavailable')
  }
  let doc = document
  let elements: Element[] = []
  const l = op.locator
  if (l) {
    // Never inspect a frame through a second target or cross the origin boundary.
    try {
      let roots = rootsOf(doc)
      for (const selector of op.frame ?? []) {
        const candidates = [...roots.keys()].flatMap((root) =>
          Array.from(root.querySelectorAll<HTMLIFrameElement>(selector))
        )
        if (!candidates.length) return missing
        if (candidates.length !== 1) return ambiguous
        const frame = candidates[0]
        if (!frame.matches('iframe,frame') || !frame.contentDocument)
          return error('frame_unavailable')
        frames.push(frame)
        doc = frame.contentDocument
        roots = rootsOf(doc)
      }
      function* query(css?: string): Iterable<Element> {
        let count = 0
        for (const [root, all] of roots) {
          const nodes = css ? root.querySelectorAll(css) : all
          count += nodes.length
          if (count > 50000) throw new Error('locator_too_broad')
          yield* nodes
        }
      }
      const locate = (l: NonNullable<ElementRequest['locator']>): Element[] => {
        const result: Element[] = []
        for (const el of query(l.css)) {
          if (el.matches('script,style,noscript,template,head,meta,link,title,html')) continue
          if (l.scope && !closest(parentOf(el), l.scope)) continue
          if (l.testId && el.getAttribute('data-testid') !== l.testId) continue
          if (l.role && role(el) !== l.role) continue
          if (l.name && !matches(name(el), l.name, l.exact)) continue
          if (l.placeholder && !matches(el.getAttribute('placeholder'), l.placeholder, l.exact))
            continue
          if (l.label && !matches(label(el), l.label, l.exact)) continue
          if (l.visible !== undefined && visible(el) !== l.visible) continue
          if (l.text || l.hasText || l.hasNotText) {
            const t = textOf(el)
            if (l.text && !matches(t, l.text, l.exact)) continue
            if (l.hasText && !matches(t, l.hasText)) continue
            if (l.hasNotText && matches(t, l.hasNotText)) continue
          }
          // getByText targets the smallest matching element.
          if (l.text && result.length && result.at(-1)!.contains(el)) result.pop()
          result.push(el)
        }
        return result
      }
      // Compute ancestry once per step. Nested containers must not multiply matches.
      const parentsOf = (items: Element[]): Set<Element> => {
        const ancestors = new Set<Element>()
        for (const item of items) {
          for (let node = parentOf(item); node && !ancestors.has(node); node = parentOf(node))
            ancestors.add(node)
        }
        return ancestors
      }
      const at = (items: Element[], n?: number): Element[] => {
        if (n === undefined) return items
        const item = items.at(n)
        return item ? [item] : []
      }
      elements = locate(l)
      for (const step of l.steps ?? []) {
        const other = at(locate(step.locator), step.locator.nth)
        switch (step.method) {
          case 'or': {
            const order = new Map([...roots.keys()].map((root, index) => [root, index]))
            elements = [...new Set([...elements, ...other])].sort((a, b) => {
              if (a === b) return 0
              const position = a.compareDocumentPosition(b)
              if (position & Node.DOCUMENT_POSITION_DISCONNECTED)
                return order.get(treeOf(a))! - order.get(treeOf(b))!
              return position & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1
            })
            break
          }
          case 'and': {
            const include = new Set(other)
            elements = elements.filter((el) => include.has(el))
            break
          }
          case 'has':
          case 'hasNot': {
            const ancestors = parentsOf(other)
            elements = elements.filter((el) => ancestors.has(el) === (step.method === 'has'))
            break
          }
          case 'find': {
            const containers = new Set(elements)
            elements = other.filter((el) => {
              for (let node = parentOf(el); node; node = parentOf(node))
                if (containers.has(node)) return true
              return false
            })
            break
          }
        }
      }
      elements = at(elements, l.nth)
    } catch (e) {
      return error(
        e instanceof Error && e.message === 'locator_too_broad'
          ? 'locator_too_broad'
          : 'invalid_locator'
      )
    }
  } else if (this instanceof Element) {
    if (!this.isConnected || this.ownerDocument !== document) return error('stale_ref')
    // A live AX reference can move after the snapshot, including into a
    // closed component. Recheck the root before reading any of its fields.
    if (insideClosedRoot(this)) return handoff
    elements = [this]
  } else if (op.x !== undefined || op.path || op.action === 'scroll') {
    const positions = op.path ?? [
      { x: op.x ?? Math.floor(innerWidth / 2), y: op.y ?? Math.floor(innerHeight / 2) }
    ]
    for (const { x, y } of positions) {
      const hit = hitAt(document, x, y)
      if (!hit) return error('point_outside_viewport')
      if (sensitive(hit) || hit.matches('iframe,frame')) return handoff
      elements = [hit]
    }
  } else if (op.action === 'type' || op.action === 'keypress') {
    const active = focused(doc)
    if (!active || active.matches('iframe,frame')) return handoff
    elements = [active]
  }
  const first = elements[0]
  const displayed = (el: Element): boolean => visible(el) && frames.every(visible)
  if (op.action === 'actionable') {
    if (elements.length > 1) return ambiguous
    return !!first && displayed(first) && enabled(first)
  }
  if (op.action === 'wait') {
    if (op.loadState)
      return op.loadState === 'domcontentloaded'
        ? doc.readyState !== 'loading'
        : doc.readyState === 'complete'
    if (elements.length > 1) return ambiguous
    switch (op.state) {
      case 'attached':
        return !!first
      case 'detached':
        return !first
      case 'hidden':
        return !first || !displayed(first)
      default:
        return !!first && displayed(first)
    }
  }
  const bounds = (el: Element): Rect => {
    const rect = el.getBoundingClientRect()
    let x = rect.left
    let y = rect.top
    for (const frame of frames) {
      const box = frame.getBoundingClientRect()
      x += box.left + frame.clientLeft
      y += box.top + frame.clientTop
    }
    return { x, y, width: rect.width, height: rect.height }
  }
  const hits: Element[] = []
  if (
    op.x !== undefined &&
    op.y !== undefined &&
    (op.action === 'read' || op.action === 'screenshot')
  ) {
    for (let el: Element | null = first; el && hits.length < 8; el = parentOf(el)) {
      if (sensitive(el)) return handoff
      if (
        op.includeNonInteractable ||
        el.matches(
          'a[href],button,input,select,textarea,summary,canvas,[contenteditable],[draggable=true],[tabindex],[onclick],[role=button],[role=link],[role=checkbox],[role=switch],[role=menuitem]'
        ) ||
        getComputedStyle(el).cursor === 'pointer'
      )
        hits.push(el)
    }
    if (op.action === 'screenshot')
      return {
        annotation: {
          point: { x: op.x, y: op.y },
          boxes: hits.map(bounds),
          viewport: { width: innerWidth, height: innerHeight }
        }
      }
  }
  const attribute = (el: Element, key: string): string | null => {
    const raw = el.getAttribute(key)
    if (raw && /^(?:href|src)$/i.test(key)) {
      let url: URL
      try {
        url = new URL(raw, doc.baseURI)
      } catch {
        throw new Error('invalid_url')
      }
      if (!/^https?:$/.test(url.protocol) || url.username || url.password)
        throw new Error('user_required')
      for (const key of [
        ...url.searchParams.keys(),
        ...new URLSearchParams(url.hash.slice(1)).keys()
      ])
        if (/token|credential|secret|signature|password|api.?key|auth|^code$/i.test(key))
          throw new Error('user_required')
    }

    return raw
  }
  if (op.action === 'evaluate' || op.action === 'evaluateAll') {
    if (op.action === 'evaluate' && (l || op.ref)) {
      if (!first) return missing
      if (elements.length > 1) return ambiguous
    }
    if (!evaluate || !op.query) return error('invalid_expression')
    const { tree, selectorPattern, attributePattern, remainingMs } = op.query
    const allowed = new RegExp(attributePattern, 'iu')
    try {
      return {
        text: evaluate(tree, {
          doc,
          elements,
          all: op.action === 'evaluateAll',
          arg: op.arg,
          remainingMs,
          sensitive,
          text: textOf,
          selectorPattern,
          attribute: (el, key) => {
            if (!allowed.test(key)) throw new Error('readonly_violation')
            return attribute(el, key)
          }
        })
      }
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : ''
      return error(
        [
          'readonly_violation',
          'user_required',
          'read_limit',
          'condition_unmet',
          'invalid_url'
        ].includes(code)
          ? code
          : 'query_failed'
      )
    }
  }
  if (op.action === 'read') {
    const property = op.property ?? 'info'
    const text = (s: string): { text: string } => ({ text: s.slice(0, 16000) })
    if (property === 'count') return text(String(elements.length))
    if (elements.length > 1 && property !== 'allTextContents') return ambiguous
    if (property === 'isVisible') return text(String(!!first && displayed(first)))
    if (property === 'isEnabled') return text(String(!!first && enabled(first)))
    if (property === 'allTextContents' && !elements.length) return text('[]')
    if (!first) return missing
    if (elements.some(sensitive)) return handoff
    switch (property) {
      case 'allTextContents': {
        const values: string[] = []
        let size = 2
        for (const el of elements) {
          const value = textOf(el)
          size += JSON.stringify(value).length + 1
          if (size > 16000) return error('read_limit')
          values.push(value)
        }
        return text(JSON.stringify(values))
      }
      case 'innerText':
        return text(textOf(first, true))
      case 'textContent':
        return text(textOf(first))
      case 'value':
        if (!first.matches('input,textarea,select')) return error('not_a_field')
        return text((first as HTMLInputElement).value)
      case 'attribute': {
        try {
          return text(attribute(first, op.attribute!) ?? 'null')
        } catch (cause) {
          return cause instanceof Error && cause.message === 'invalid_url'
            ? error('invalid_url')
            : handoff
        }
      }
      default: {
        const info = (el: Element): Record<string, string | boolean | Rect | undefined> => ({
          tag: el.localName,
          role: role(el).slice(0, 80),
          name: normalize(name(el)).slice(0, 512),
          testId: el.getAttribute('data-testid')?.slice(0, 256),
          visibleText: normalize(textOf(el, true)).slice(0, 512),
          selector: el.id ? '#' + CSS.escape(el.id).slice(0, 256) : undefined,
          visible: displayed(el),
          enabled: enabled(el),
          bounds: bounds(el)
        })
        if (op.x === undefined) return text(JSON.stringify(info(first)))
        const results = hits.map(info)
        while (JSON.stringify(results).length > 16000) results.pop()
        return text(JSON.stringify(results))
      }
    }
  }
  if (!first) return missing
  if (elements.length > 1) return ambiguous
  const fileInput = (el: Element): boolean =>
    !!op.interceptChooser && op.action === 'click' && el.matches('input[type=file]')
  if (sensitive(first) && !fileInput(first)) return handoff
  if (op.action === 'readable')
    return first.matches(
      'input:not([type]),input:is([type=text],[type=email],[type=search],[type=url],[type=tel]),textarea'
    ) && displayed(first)
      ? 'readable'
      : 'protected'
  if (!displayed(first)) return error(op.ref ? 'stale_ref' : 'not_visible')
  if (op.action === 'downloadMedia') {
    const selector = 'img, video, source, a[href]'
    const media = first.closest(selector) ?? first.querySelector(selector)
    if (!media || sensitive(media)) return error('media_unavailable')
    const src =
      (media as HTMLMediaElement).currentSrc ||
      media.getAttribute('src')?.trim() ||
      media.getAttribute('href')?.trim()
    const url = src && URL.parse(src, doc.baseURI)
    if (
      !url ||
      (url.protocol === 'blob:' && (window !== window.top || url.origin !== location.origin)) ||
      !/^(https?|blob):$/.test(url.protocol) ||
      url.username ||
      url.password
    )
      return error('download_denied')
    const filename =
      (url.protocol === 'blob:' && media.getAttribute('download')) ||
      url.pathname.split('/').pop() ||
      'download'
    return { media: url.href, filename: filename.slice(0, 256) }
  }
  if (op.action === 'screenshot') {
    const clip = bounds(first)
    if (!op.entered) {
      clip.x += parent.scrollX
      clip.y += parent.scrollY
    }
    return { clip }
  }
  if (op.action === 'scroll' && op.deltaX === undefined && op.deltaY === undefined) {
    first.scrollIntoView({ block: 'center', behavior: 'instant' })
    return 'scrolled'
  }
  if (!enabled(first)) return error('disabled')
  if (op.action === 'check' || op.action === 'uncheck') {
    if (
      !first.matches(
        'input[type=checkbox],input[type=radio],[role=checkbox],[role=radio],[role=switch]'
      )
    )
      return error('not_checkable')
    const checked = (): boolean =>
      first.matches('input')
        ? (first as HTMLInputElement).checked
        : first.getAttribute('aria-checked') === 'true'
    const desired = op.action === 'check'
    if (checked() !== desired) {
      if (!desired && role(first) === 'radio') return error('not_checkable')
      ;(first as HTMLElement).click()
      if (checked() !== desired) return error('state_unchanged')
    }
    return desired ? 'checked' : 'unchecked'
  }
  const emit = (el: Element): string => {
    el.dispatchEvent(
      new InputEvent('input', {
        bubbles: true,
        composed: true,
        data: op.text,
        inputType: 'insertText'
      })
    )
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return 'edited'
  }
  if (op.action === 'select') {
    if (!first.matches('select')) return error('not_a_select')
    const select = first as HTMLSelectElement
    const options = Array.from(select.options)
    const picked = new Set<HTMLOptionElement>()
    for (const match of op.values!) {
      const choice = options.find((o) =>
        typeof match === 'string'
          ? o.value === match
          : 'label' in match
            ? o.label === match.label
            : 'index' in match
              ? o.index === match.index
              : o.value === match.value
      )
      if (!choice || !enabled(choice)) return error('option_unavailable')
      picked.add(choice)
    }
    if (!select.multiple && picked.size > 1) return error('multiple_not_allowed')
    select.selectedIndex = -1
    for (const option of picked) option.selected = true
    return emit(select)
  }
  const el = first as HTMLElement
  if (
    op.action === 'fill' ||
    op.action === 'append' ||
    op.action === 'type' ||
    op.action === 'pressSequentially'
  ) {
    const input = el as HTMLInputElement
    if (input.readOnly || el.matches('[aria-readonly=true]')) return error('readonly')
    if (
      !el.isContentEditable &&
      !el.matches('textarea') &&
      !(
        el.matches('input') &&
        [
          'text',
          'search',
          'url',
          'tel',
          'email',
          'number',
          'date',
          'time',
          'month',
          'week',
          'datetime-local'
        ].includes(input.type)
      )
    )
      return handoff
    if (op.action === 'type' || op.action === 'pressSequentially') {
      // A weak marker lives only in this isolated world, never on the page's
      // DOM. Resolving the locator again must not redirect a partial edit.
      const target = Symbol.for('daswork.sequentialInput')
      const world = window as Window & { [target]?: WeakRef<Element> }
      if (!op.typing || op.typing === 'focus') el.focus()
      else if (world[target]?.deref() !== el) return error('target_changed')
      if (
        focused(doc) !== el ||
        !el.isConnected ||
        sensitive(el) ||
        frames.some((frame) => focused(frame.ownerDocument) !== frame)
      )
        return handoff
      if (op.typing === 'focus') world[target] = new WeakRef(el)
      if (op.typing === 'last') delete world[target]
      return 'insert'
    }
    const old = el.isContentEditable ? el.innerText : input.value
    const value = op.action === 'append' ? old + op.text! : op.text!
    if (input.maxLength >= 0 && value.length > input.maxLength) return error('field_limit')
    if (el.isContentEditable) {
      if (op.action === 'append') el.append(doc.createTextNode(op.text!))
      else el.innerText = value
    } else {
      if (['number', 'date', 'time', 'month', 'week', 'datetime-local'].includes(input.type)) {
        const probe = doc.createElement('input')
        probe.type = input.type
        probe.value = value
        if (probe.value !== value) return error('invalid_value')
      }
      input.value = value
    }
    return emit(el)
  }
  if (op.action === 'keypress') {
    if (op.ref || op.locator) el.focus()
    if (
      focused(doc) !== el ||
      !el.isConnected ||
      sensitive(el) ||
      frames.some((frame) => focused(frame.ownerDocument) !== frame)
    )
      return handoff
    return 'key'
  }
  if (op.path || op.x !== undefined || (!op.locator && !op.ref))
    return {
      point: op.path?.[0] ?? {
        x: op.x ?? Math.floor(innerWidth / 2),
        y: op.y ?? Math.floor(innerHeight / 2)
      }
    }
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
  const rect = el.getBoundingClientRect()
  let x = Math.floor(
    (Math.max(0, rect.left) + Math.min(doc.documentElement.clientWidth, rect.right)) / 2
  )
  let y = Math.floor(
    (Math.max(0, rect.top) + Math.min(doc.documentElement.clientHeight, rect.bottom)) / 2
  )
  let target: Element = el
  for (let i = frames.length - 1; i >= -1; i--) {
    const hit = hitAt(target.ownerDocument, x, y)
    let node = hit
    while (node && node !== target) node = parentOf(node)
    if (!hit || !node || (sensitive(hit) && !fileInput(hit))) return error('target_obscured')
    if (i < 0) break
    const frame = frames[i]
    const box = frame.getBoundingClientRect()
    x += Math.floor(box.left) + frame.clientLeft
    y += Math.floor(box.top) + frame.clientTop
    target = frame
  }
  return { point: { x, y } }
}
