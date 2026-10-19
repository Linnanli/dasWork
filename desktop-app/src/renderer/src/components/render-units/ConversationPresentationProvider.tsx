import { useContext, type ReactNode } from 'react'
import { ReadOnlyContext } from './conversationPresentationContext'

/** Presentation capability boundary; this grants no Main or native execution authority. */
export function ConversationPresentationProvider({
  readOnly,
  children
}: {
  readOnly: boolean
  children: ReactNode
}): React.JSX.Element {
  const inherited = useContext(ReadOnlyContext)
  return (
    <ReadOnlyContext.Provider value={readOnly || inherited}>{children}</ReadOnlyContext.Provider>
  )
}
