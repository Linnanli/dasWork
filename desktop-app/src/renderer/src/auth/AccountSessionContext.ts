import { createContext, useContext } from 'react'

export type AccountSessionState = {
  busy: boolean
  invalidateSession(): void
}

export const AccountSessionContext = createContext<AccountSessionState | null>(null)

export function useAccountSession(): AccountSessionState | null {
  return useContext(AccountSessionContext)
}
