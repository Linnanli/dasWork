import App from '../App'
import { useAccountSession } from './AccountSessionContext'

export function AuthenticatedWorkspace(): React.JSX.Element {
  const session = useAccountSession()
  if (!session) throw new Error('Account session context is unavailable')
  return <App />
}
