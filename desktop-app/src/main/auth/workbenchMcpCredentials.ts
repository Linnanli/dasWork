import { link, lstat, realpath, symlink, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

// Native keyring entries are keyed by server, not by enterprise account. Pin native
// OAuth to this account's private file. Only app-server reads/writes its contents.
const filename = '.credentials.json'

export async function prepareWorkbenchMcpCredentials(accountHome: string): Promise<string> {
  if (
    !(await lstat(dirname(accountHome))).isDirectory() ||
    !(await lstat(accountHome)).isDirectory()
  )
    throw new Error('工作台 MCP 授权目录无效。')
  const target = join(await realpath(accountHome), filename)
  try {
    await writeFile(target, '{}', { flag: 'wx', mode: 0o600 })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const info = await lstat(target)
  if (!info.isFile() || (process.platform !== 'win32' && (info.mode & 0o077) !== 0))
    throw new Error('工作台 MCP 授权存储不是私有文件。')
  return target
}

/** Bind only the native OAuth file, never the account's config or inference secrets. */
export async function bindWorkbenchMcpCredentials(
  home: string,
  accountHome: string
): Promise<void> {
  const target = await prepareWorkbenchMcpCredentials(accountHome)
  const source = join(home, filename)
  // A symlink follows replacement of the account file. Windows links need no
  // developer privileges; rmcp currently updates the file in place (fs::write).
  try {
    if (process.platform === 'win32') await link(target, source)
    else await symlink(target, source, 'file')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    const existing = await lstat(source)
    if (process.platform === 'win32') {
      const expected = await lstat(target)
      if (existing.isFile() && expected.dev === existing.dev && expected.ino === existing.ino)
        return
    } else if (existing.isSymbolicLink() && (await realpath(source)) === target) {
      return
    }
    throw new Error('工作台 MCP 授权存储归属不匹配。')
  }
}
