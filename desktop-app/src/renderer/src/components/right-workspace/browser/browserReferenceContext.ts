import { createContext } from 'react'
import type {
  BrowserTarget,
  BrowserReference,
  BrowserPermission
} from '../../../../../shared/browserWorkspaceApi'

export const permissionNames: Record<BrowserPermission, string> = {
  notifications: '通知',
  geolocation: '位置'
}

export type BrowserAttachment = {
  selected?: BrowserTarget
  saved?: ReadonlyMap<string, BrowserReference>
  save(reference: BrowserReference): void
  annotations?: ReadonlyMap<string, BrowserReference>
  disabled: boolean
  select(reference?: BrowserTarget): void
  sendAnnotation(reference: BrowserReference): Promise<void>
}

export const BrowserReferenceContext = createContext<BrowserAttachment | undefined>(undefined)
