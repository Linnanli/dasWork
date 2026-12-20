import { createContext, useContext } from 'react'
import type { PageReference } from '../../../../shared/pluginPages'
import type { PluginFrames } from './PluginFrames'

export type OpenPage = (ref: PageReference, title: string) => void
export type PageContext = {
  threadId: string
  frames: PluginFrames
  visible: boolean
  open: OpenPage
  close?: (ref: PageReference) => void
  revision: number
}
export const PluginPageContext = createContext<PageContext | null>(null)

export function useOpenPluginPage(): OpenPage | undefined {
  const context = useContext(PluginPageContext)
  return context?.visible ? context.open : undefined
}
