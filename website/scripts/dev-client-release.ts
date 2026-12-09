import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import type { Plugin } from 'vite'

const endpoint = '/api/enterprise/public/client-releases'
const formats = {
  '.pkg': 'macos',
  '.dmg': 'macos',
  '.exe': 'windows',
  '.AppImage': 'linux',
  '.deb': 'linux',
  '.snap': 'linux'
} as const

export function devClientRelease(): Plugin {
  return {
    name: 'local-client-release',
    async configureServer(server) {
      const input = process.env.DASWORK_DEV_INSTALLER
      if (!input) return
      const host = server.config.server.host
      if (host && host !== 'localhost' && host !== '127.0.0.1' && host !== '::1') {
        throw new Error('Use a loopback host with DASWORK_DEV_INSTALLER')
      }
      const path = resolve(input)
      const name = basename(path)
      const extension = extname(name) as keyof typeof formats
      const platform = formats[extension]
      const version = /^daswork-((?:0|[1-9]\d{0,8})(?:\.(?:0|[1-9]\d{0,8})){2})-(?:x64|arm64|x86_64|amd64)(?:-setup)?\.[A-Za-z]+$/u.exec(name)?.[1]
      const metadata = await stat(path)
      if (!platform || !version || !metadata.isFile() || metadata.size < 1) {
        throw new Error('DASWORK_DEV_INSTALLER must point to a non-empty DasWork build output')
      }
      const connection = process.env.DASWORK_DEV_SITE_CONNECTION?.trim() ?? ''
      if (connection && !/^--dw1~[A-Za-z0-9_.-]+~[A-Za-z0-9_-]{86}$/u.test(connection)) {
        throw new Error('DASWORK_DEV_SITE_CONNECTION must contain the signed connection')
      }
      const fileName = name.slice(0, -extension.length) + connection + extension
      if (fileName.length > 240) throw new Error('Installer filename exceeds 240 characters')
      const hash = createHash('sha256')
      for await (const chunk of createReadStream(path)) hash.update(chunk)
      const id = randomUUID()
      const format = extension.slice(1).toLowerCase()
      const arch = name.endsWith('-arm64' + extension) ? 'arm64' : 'x64'
      const manifest = JSON.stringify({
        version,
        description: '',
        publishedAt: metadata.mtime.toISOString(),
        assets: [{ id, platform, arch, format, fileName, sizeBytes: metadata.size, sha256: hash.digest('hex') }]
      })

      server.middlewares.use((request, response, next) => {
        const url = new URL(request.url || '/', 'http://localhost')
        if (request.method !== 'GET' && request.method !== 'HEAD') return next()
        if (url.pathname !== endpoint && url.pathname !== endpoint + '/files/' + id) return next()
        response.setHeader('Cache-Control', 'no-store')
        if (url.pathname === endpoint) {
          const major = url.searchParams.get('major')
          if (major !== null && major !== version.split('.')[0]) {
            response.statusCode = 204
            return response.end()
          }
          response.setHeader('Content-Type', 'application/json')
          return response.end(request.method === 'HEAD' ? undefined : manifest)
        }
        response.setHeader('Content-Type', 'application/octet-stream')
        response.setHeader('Content-Disposition', 'attachment; filename="' + fileName + '"')
        response.setHeader('Content-Length', metadata.size)
        if (request.method === 'HEAD') return response.end()
        const file = createReadStream(path)
        response.once('close', () => file.destroy())
        file.once('error', (error) => response.destroy(error)).pipe(response)
      })
    }
  }
}
