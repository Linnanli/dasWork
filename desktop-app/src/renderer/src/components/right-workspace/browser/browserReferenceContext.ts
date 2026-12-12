import { createContext } from 'react'
import type { BrowserReference } from '../../../../../shared/browserWorkspaceApi'

export type BrowserAttachment = {
  selected?: BrowserReference
  disabled: boolean
  select(reference?: BrowserReference): void
}

export const BrowserReferenceContext = createContext<BrowserAttachment | undefined>(undefined)
