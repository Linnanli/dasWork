import assert from 'node:assert/strict'

export const origin = process.env.DASWORK_TEST_DESKTOP_HUB_TLS
export const password = process.env.DASWORK_HUB_E2E_PASSWORD
export const baseUrl = origin + '/api'
export const root = '/enterprise/skills-hub'

export async function request(
  path: string,
  token?: string,
  data?: object,
  status = 200
): Promise<unknown> {
  if (
    !/^https:\/\/127\.0\.0\.1:\d+$/.test(origin ?? '') ||
    !/^dwhub[a-z0-9]+$/.test(process.env.DASWORK_HUB_PROJECT ?? '') ||
    !password
  )
    throw new Error('Use a disposable loopback Hub with test credentials')
  const response = await fetch(baseUrl + path, {
    method: data ? 'POST' : 'GET',
    redirect: 'error',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {})
    },
    body: data ? JSON.stringify(data) : undefined,
    signal: AbortSignal.timeout(25000)
  })
  assert.equal(response.status, status, path)
  if (status !== 200) {
    await response.body?.cancel()
    return
  }
  const json = (await response.json()) as { code: number; data: unknown }
  assert.equal(json.code, 200, path)
  return json.data
}

export type Entry = { name: string; id: string; updated_at: string; forceDisabled?: boolean }
export const relist = async (token: string, name: string): Promise<void> => {
  const list = (await request(root + '/unlisted', token)) as { items: Entry[] }
  const hidden = list.items.find((e) => e.name === name)
  if (!hidden) return
  const path = root + '/lifecycle/' + name
  const { submissionId, revision, scanId, digest } = (await request(
    path + '/evidence',
    token
  )) as Record<string, unknown>
  await request(path + '/RELIST', token, {
    updated: hidden.updated_at,
    submissionId,
    revision,
    scanId,
    digest
  })
}
