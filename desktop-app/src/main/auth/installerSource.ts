import { open } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'

export async function readInstallerSource(executable: string): Promise<string | undefined> {
  if (process.platform === 'linux') {
    return process.env.APPIMAGE ? basename(process.env.APPIMAGE) : undefined
  }
  const file =
    process.platform === 'darwin'
      ? '/Library/Application Support/DasWork/enterprise-site-source'
      : join(dirname(executable), 'enterprise-site-source')
  try {
    const handle = await open(file)
    try {
      const buffer = Buffer.alloc(257)
      const { bytesRead } = await handle.read(buffer, 0, buffer.length)
      return bytesRead <= 256 ? buffer.toString('utf8', 0, bytesRead).trim() : undefined
    } finally {
      await handle.close()
    }
  } catch {
    return undefined
  }
}
