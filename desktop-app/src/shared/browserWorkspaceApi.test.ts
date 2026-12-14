import { describe, expect, it } from 'vitest'

import {
  BROWSER_WORKSPACE_BLANK_URL,
  BROWSER_WORKSPACE_API_VERSION,
  browserReferenceSchema,
  browserControlSchema,
  type BrowserReference,
  browserAnnotations,
  browserTargetSchema,
  browserWorkspaceCreateRequestSchema,
  browserWorkspaceEventSchema,
  browserWorkspaceNavigateRequestSchema,
  browserWorkspaceSetBoundsRequestSchema,
  isBrowserWorkspaceUrl
} from './browserWorkspaceApi'

const bounds = { x: 0, y: 0, width: 640, height: 480 }

describe('browser workspace API schemas', () => {
  it('accepts only an explicit address without credentials or a borrowed tab handle', () => {
    const query = { background: true, url: 'https://example.test/search' }
    expect(browserTargetSchema.parse(query)).toEqual(query)
    expect(browserTargetSchema.safeParse({ ...query, viewId: 'browser-1' }).success).toBe(false)
    for (const url of ['file:///tmp/test', 'about:blank', 'https://user:pass@example.test/']) {
      expect(browserTargetSchema.safeParse({ ...query, url }).success).toBe(false)
    }
  })

  it('uses the same HTTP/HTTPS policy for browser-initiated navigation', () => {
    expect(isBrowserWorkspaceUrl(BROWSER_WORKSPACE_BLANK_URL)).toBe(true)
    expect(isBrowserWorkspaceUrl('http://example.com')).toBe(true)
    expect(isBrowserWorkspaceUrl('https://example.com')).toBe(true)
    expect(isBrowserWorkspaceUrl('file:///etc/passwd')).toBe(false)
    expect(isBrowserWorkspaceUrl('javascript:alert(1)')).toBe(false)
  })

  it('allows a blank workspace but never a blank tab grant', () => {
    const ref = { viewId: 'browser-1', documentId: '7bde529a-7e99-461c-9b41-ef96361d94be' }
    expect(browserReferenceSchema.safeParse({ ...ref, url: 'https://example.com' }).success).toBe(
      true
    )
    expect(
      browserReferenceSchema.safeParse({ ...ref, url: BROWSER_WORKSPACE_BLANK_URL }).success
    ).toBe(false)
  })

  it('preserves grouped annotations and rejects repeated selection ids', () => {
    const ref = {
      viewId: 'browser-1',
      documentId: crypto.randomUUID(),
      url: 'https://example.com/'
    }
    const a = { id: crypto.randomUUID(), label: 'button', comment: 'first' }
    const b = { id: crypto.randomUUID(), label: 'area', comment: 'second' }
    const group = (other: typeof a): BrowserReference => ({
      ...ref,
      annotation: { ...a, others: [other] }
    })
    expect(browserAnnotations(browserReferenceSchema.parse(group(b)))).toEqual([a, b])
    expect(browserReferenceSchema.safeParse(group(a)).success).toBe(false)
    const shot = { ...a, screenshot: true }
    expect(browserReferenceSchema.parse({ ...ref, annotation: shot }).annotation).toEqual(shot)
    expect(
      browserReferenceSchema.safeParse({
        ...ref,
        annotation: { ...shot, previewUrl: 'data:image/jpeg;base64,forged' }
      }).success
    ).toBe(false)
    const control = { version: 1, viewId: ref.viewId, documentId: ref.documentId }
    const cmd = { action: 'annotate', screenshot: true }
    expect(browserControlSchema.parse({ ...control, command: cmd }).command).toEqual(cmd)
    expect(
      browserControlSchema.safeParse({
        ...control,
        command: { ...cmd, clip: { x: 0, y: 0, width: 32, height: 32 } }
      }).success
    ).toBe(false)
  })

  it('accepts bounded browser view requests', () => {
    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'https://example.com',
        bounds
      }).success
    ).toBe(true)

    expect(
      browserWorkspaceNavigateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: 'browser-1',
        url: 'https://example.com/docs'
      }).success
    ).toBe(true)

    expect(
      browserWorkspaceSetBoundsRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        viewId: 'browser-1',
        bounds: { x: 8, y: 8, width: 800, height: 0 }
      }).success
    ).toBe(true)

    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: BROWSER_WORKSPACE_BLANK_URL,
        bounds
      }).success
    ).toBe(true)
  })

  it('accepts HTTP/HTTPS and rejects unsafe schemes, malformed bounds, and arbitrary view options', () => {
    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'http://example.com',
        bounds
      }).success
    ).toBe(true)

    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'file:///etc/passwd',
        bounds,
        webPreferences: { nodeIntegration: true }
      }).success
    ).toBe(false)

    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'javascript:alert(1)',
        bounds,
        webPreferences: { nodeIntegration: true }
      }).success
    ).toBe(false)

    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'data:text/html,hello',
        bounds,
        webPreferences: { nodeIntegration: true }
      }).success
    ).toBe(false)

    expect(
      browserWorkspaceCreateRequestSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        workspaceId: 'workspace-1',
        url: 'https://example.com',
        bounds: { x: 0, y: 0, width: 0, height: 480 },
        webPreferences: { nodeIntegration: true }
      }).success
    ).toBe(false)
  })

  it('keeps events strict', () => {
    expect(
      browserWorkspaceEventSchema.safeParse({
        version: BROWSER_WORKSPACE_API_VERSION,
        type: 'updated',
        view: {
          viewId: 'browser-1',
          workspaceId: 'workspace-1',
          url: 'https://example.com',
          state: 'ready',
          loading: false,
          bounds,
          canGoBack: false,
          canGoForward: false,
          createdAt: '2026-08-01T00:00:00.000Z',
          updatedAt: '2026-08-01T00:00:00.000Z',
          sessionPartition: 'persist:secret'
        }
      }).success
    ).toBe(false)
  })
})
