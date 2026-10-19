import { useState } from 'react'
import { EnterpriseCatalogPanel } from './EnterpriseCatalogPanel'
import { EnterpriseChatPanel } from './EnterpriseChatPanel'

export function EnterpriseWorkspace({
  disabled,
  onSessionInvalid
}: {
  disabled: boolean
  onSessionInvalid(): void
}): React.JSX.Element {
  const [modelReady, setModelReady] = useState(false)
  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <div className="rounded-xl border p-4">
        <EnterpriseCatalogPanel
          disabled={disabled}
          onSelectionChange={setModelReady}
          onSessionInvalid={onSessionInvalid}
        />
      </div>
      <EnterpriseChatPanel
        modelReady={modelReady}
        disabled={disabled}
        onSessionInvalid={onSessionInvalid}
      />
    </div>
  )
}
