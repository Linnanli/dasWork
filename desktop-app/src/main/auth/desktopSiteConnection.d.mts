import type { KeyLike } from 'node:crypto'

export function normalizeEnterpriseSiteUrl(value: string, allowLoopback?: boolean): string
export function signSiteConnection(value: string, privateKey: KeyLike): string
export function verifySiteConnection(input?: string, publicKey?: string): string | undefined
export function downloadName(original: string, connection: string): string
