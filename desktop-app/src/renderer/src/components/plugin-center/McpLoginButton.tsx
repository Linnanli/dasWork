import * as React from 'react'
import { Button } from '@/components/ui/button'
import { canAuthorize, McpAuthorizationContext, type Server } from './McpAuthorization'

export function McpLoginButton({
  server,
  pluginId,
  disabled
}: {
  server: Server
  pluginId?: string
  disabled?: boolean
}): React.JSX.Element | null {
  const authorize = React.useContext(McpAuthorizationContext)
  if (!authorize || !canAuthorize(server)) return null
  const label = server.authStatus === 'oAuth' ? '重新授权' : '连接'
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={disabled}
      aria-label={`${label} ${server.displayName ?? server.name}`}
      onClick={() => void authorize(server, pluginId)}
    >
      {label}
    </Button>
  )
}
