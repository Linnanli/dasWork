import { createContext, useContext, type ReactNode } from 'react'

export type AccountSessionState = {
  busy: boolean
  invalidateSession(): void
  accountControl?: ReactNode
}

export const AccountSessionContext = createContext<AccountSessionState | null>(null)

export function useAccountSession(): AccountSessionState | null {
  return useContext(AccountSessionContext)
}
