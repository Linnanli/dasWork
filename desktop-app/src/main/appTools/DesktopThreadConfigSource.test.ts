import { describe, expect, it } from 'vitest'

import { DesktopThreadConfigSource, mergeDesktopThreadConfig } from './DesktopThreadConfigSource'

describe('DesktopThreadConfigSource', () => {
  it('keeps the official Codex MCP service separate from the DasWork bridge', () => {
    const official = { command: '/official/codex-app-tools', enabled: true }
    const merged = mergeDesktopThreadConfig(
      { mcp_servers: { codex_app: official } },
      new DesktopThreadConfigSource({ pipePath: '/tmp/d.sock', pluginRoot: '/daswork' }).snapshot()
    )
    expect(merged?.mcp_servers).toMatchObject({
      codex_app: official,
      daswork_app: { enabled: true, env: { DASWORK_APP_TOOLS_PIPE_PATH: '/tmp/d.sock' } }
    })
  })
  it('creates one main-owned MCP projection with the private pipe path', () => {
    const pluginRoot =
      '/Applications/DasWork.app/Contents/Resources/plugins/daswork-bundled/plugins/daswork-app-tools'
    const config = new DesktopThreadConfigSource({
      pipePath: '/private/tmp/daswork-app-tools.sock',
      pluginRoot,
      platform: 'darwin'
    }).snapshot()

    expect(config).toEqual({
      mcp_servers: {
        daswork_app: {
          command:
            '/Applications/DasWork.app/Contents/Resources/plugins/daswork-bundled/plugins/daswork-app-tools/scripts/launch_daswork_app_tools_mcp',
          args: [
            '/Applications/DasWork.app/Contents/Resources/plugins/daswork-bundled/plugins/daswork-app-tools/server.mjs'
          ],
          cwd: '/Applications/DasWork.app/Contents/Resources/plugins/daswork-bundled/plugins/daswork-app-tools',
          enabled: true,
          env: {
            DASWORK_APP_TOOLS_PIPE_PATH: '/private/tmp/daswork-app-tools.sock',
            DASWORK_MCP_NODE_PATH: process.execPath,
            ELECTRON_RUN_AS_NODE: '1'
          },
          startup_timeout_sec: 10,
          tool_timeout_sec: 3600
        }
      }
    })
  })

  it('keeps custom model-provider configuration intact', () => {
    const merged = mergeDesktopThreadConfig(
      {
        model_provider: 'company',
        model_providers: { company: { base_url: 'https://models.example.test/v1' } }
      },
      new DesktopThreadConfigSource({
        pipePath: '/tmp/c.sock',
        pluginRoot: '/plugin-root',
        platform: 'linux'
      }).snapshot()
    )

    expect(merged).toMatchObject({
      model_provider: 'company',
      model_providers: { company: { base_url: 'https://models.example.test/v1' } },
      mcp_servers: {
        daswork_app: {
          env: expect.objectContaining({ DASWORK_APP_TOOLS_PIPE_PATH: '/tmp/c.sock' })
        }
      }
    })
  })

  it('fails instead of silently replacing an owned MCP configuration', () => {
    expect(() =>
      mergeDesktopThreadConfig(
        { mcp_servers: { daswork_app: { command: 'other' } } },
        new DesktopThreadConfigSource({
          pipePath: '/tmp/c.sock',
          pluginRoot: '/plugin-root'
        }).snapshot()
      )
    ).toThrow('Desktop MCP server configuration conflicts')
  })
})
