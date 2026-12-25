import { resolve } from 'node:path'
import { createCodexContextCatalogClient } from '@daswork/codex-app-server-client'

export function isolatedCodex(
  root: string,
  home: string
): ReturnType<typeof createCodexContextCatalogClient> {
  return createCodexContextCatalogClient({
    experimentalApi: true,
    transport: {
      type: 'stdio',
      stdio: {
        command: process.execPath,
        args: [
          resolve('node_modules/@openai/codex/bin/codex.js'),
          'app-server',
          '--listen',
          'stdio://',
          '-c',
          'features.remote_plugin=false'
        ],
        cwd: root,
        env: { PATH: process.env.PATH, HOME: root, USERPROFILE: root, CODEX_HOME: home }
      }
    }
  })
}
