import assert from 'node:assert/strict'
import { test } from 'node:test'

import worker from './website-worker.mjs'

test('removed API routes return 404', async () => {
  const requests = [
    new Request('https://cherryai.com/api/configs?product=website'),
    new Request('https://cherryai.com/api/website/themes?limit=6'),
    new Request('https://cherryai.com/api/website/theme-submissions', { method: 'POST' }),
    new Request('https://cherryai.com/api/admin/files')
  ]

  for (const request of requests) {
    const response = await worker.fetch(request, {})
    assert.equal(response.status, 404, request.url)
  }
})

test('static requests retain the asset binding', async () => {
  const response = await worker.fetch(new Request('https://cherryai.com/docs/en/'), {
    ASSETS: { fetch: async () => new Response('docs') }
  })
  assert.equal(await response.text(), 'docs')
})
