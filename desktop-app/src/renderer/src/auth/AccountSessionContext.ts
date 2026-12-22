import { createContext, useContext, type ReactNode } from 'react'

export type AccountSessionState = {
  displayName?: string
  login?: string
  busy: boolean
  invalidateSession(): void
  accountPanel: ReactNode
  setAccountOpen(open: boolean): void
  logout(): void
}

export const AccountSessionContext = createContext<AccountSessionState | null>(null)

export function useAccountSession(): AccountSessionState | null {
  return useContext(AccountSessionContext)
}
