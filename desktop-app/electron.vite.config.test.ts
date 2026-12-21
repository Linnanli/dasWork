import { mkdtemp, rm, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import { join } from 'path'
import { describe, expect, it } from 'vitest'

import { applyLoadedAdminBackendEnv, loadAdminBackendDotEnv } from './electron.vite.config'

describe('applyLoadedAdminBackendEnv', () => {
  it('copies only the two enterprise URLs and ignores obsolete admin settings', () => {
    const env: NodeJS.ProcessEnv = {}

    applyLoadedAdminBackendEnv(env, {
      ADMIN_BACKEND_URL: 'https://admin.example.com',
      ADMIN_BACKEND_MODEL_USER_ID: 'user-1',
      ADMIN_BACKEND_MODEL_CACHE_TTL_MS: '5',
      DASWORK_ENTERPRISE_API_BASE_URL: 'http://127.0.0.1:8002/api',
      DASWORK_ENTERPRISE_INFERENCE_BASE_URL: 'https://localhost:4812/v1',
      OTHER_VALUE: 'ignored'
    })

    expect(env).toEqual({
      DASWORK_ENTERPRISE_API_BASE_URL: 'http://127.0.0.1:8002/api',
      DASWORK_ENTERPRISE_INFERENCE_BASE_URL: 'https://localhost:4812/v1'
    })
  })

  it('does not overwrite explicit backend URLs from process env', () => {
    const env: NodeJS.ProcessEnv = {
      DASWORK_ENTERPRISE_API_BASE_URL: 'https://shell.example.com/api',
      DASWORK_ENTERPRISE_INFERENCE_BASE_URL: 'https://localhost:4711/v1'
    }

    applyLoadedAdminBackendEnv(env, {
      DASWORK_ENTERPRISE_API_BASE_URL: 'http://127.0.0.1:8002/api',
      DASWORK_ENTERPRISE_INFERENCE_BASE_URL: 'https://localhost:4822/v1'
    })

    expect(env['DASWORK_ENTERPRISE_API_BASE_URL']).toBe('https://shell.example.com/api')
    expect(env['DASWORK_ENTERPRISE_INFERENCE_BASE_URL']).toBe('https://localhost:4711/v1')
  })

  it('ignores blank enterprise URLs', () => {
    const env: NodeJS.ProcessEnv = {}

    applyLoadedAdminBackendEnv(env, {
      DASWORK_ENTERPRISE_API_BASE_URL: '   ',
      DASWORK_ENTERPRISE_INFERENCE_BASE_URL: '   '
    })

    expect(env).toEqual({})
  })
})

describe('loadAdminBackendDotEnv', () => {
  it('loads backend URLs from Vite dotenv files', async () => {
    const fixtureDir = await mkdtemp(join(tmpdir(), 'desktop-env-'))

    try {
      await writeFile(
        join(fixtureDir, '.env'),
        [
          'DASWORK_ENTERPRISE_API_BASE_URL=http://127.0.0.1:8002/api',
          'DASWORK_ENTERPRISE_INFERENCE_BASE_URL=https://127.0.0.1:4812/v1',
          ''
        ].join('\n')
      )
      const env: NodeJS.ProcessEnv = {}

      loadAdminBackendDotEnv('development', fixtureDir, env)

      expect(env['DASWORK_ENTERPRISE_API_BASE_URL']).toBe('http://127.0.0.1:8002/api')
      expect(env['DASWORK_ENTERPRISE_INFERENCE_BASE_URL']).toBe('https://127.0.0.1:4812/v1')
    } finally {
      await rm(fixtureDir, { recursive: true, force: true })
    }
  })
})
