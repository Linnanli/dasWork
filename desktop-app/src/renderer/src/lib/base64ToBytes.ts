export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const decoded = atob(value)
  return Uint8Array.from(decoded, (character) => character.charCodeAt(0))
}
