/** Read the current key first and copy old branded state without deleting its recovery copy. */
export function readMigratedStorageValue(
  storage: Pick<Storage, 'getItem' | 'setItem'>,
  key: string
): string | null {
  const current = storage.getItem(key)
  if (current !== null || !key.startsWith('daswork.')) return current
  const legacy = storage.getItem(`das-cowork.${key.slice('daswork.'.length)}`)
  if (legacy !== null) {
    try {
      storage.setItem(key, legacy)
    } catch {
      // A full or read-only storage must not hide already saved state.
    }
  }
  return legacy
}
