import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { EnterpriseCatalogResult } from '../../../shared/enterpriseCatalogApi'

type View = Extract<EnterpriseCatalogResult, { ok: true }>
export function EnterpriseCatalogPanel({
  disabled = false,
  onSelectionChange,
  onSessionInvalid
}: {
  disabled?: boolean
  onSelectionChange?(ready: boolean): void
  onSessionInvalid?(): void
}): React.JSX.Element {
  const callbacks = useRef({ onSelectionChange, onSessionInvalid })
  useLayoutEffect(() => {
    callbacks.current = { onSelectionChange, onSessionInvalid }
  }, [onSelectionChange, onSessionInvalid])
  const [view, setView] = useState<View | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const mounted = useRef(false)
  const pending = useRef(false)
  const read = useCallback(
    async (modelId?: string): Promise<void> => {
      if (pending.current) return
      pending.current = true
      setBusy(true)
      callbacks.current.onSelectionChange?.(false)
      try {
        const api = window.desktopApp.enterpriseCatalog
        const model = view?.catalog.models.find((item) => item.id === modelId)
        const requestId = crypto.randomUUID()
        const result =
          model && view
            ? await api.select({
                requestId,
                modelId: model.id,
                policyEpoch: view.catalog.policyEpoch,
                catalogVersion: view.catalog.catalogVersion,
                capabilityDigest: model.capabilityDigest
              })
            : await api.refresh({ requestId })
        if (!mounted.current) return
        if (!result.ok && (result.code === 'AUTH_CHANGED' || result.code === 'AUTH_UNAVAILABLE'))
          callbacks.current.onSessionInvalid?.()
        callbacks.current.onSelectionChange?.(
          result.ok && result.selection === 'SELECTED' && result.selectedModelId !== null
        )
        setView(result.ok ? result : null)
        setError(!result.ok)
      } catch {
        if (mounted.current) {
          setView(null)
          setError(true)
        }
      } finally {
        pending.current = false
        if (mounted.current) setBusy(false)
      }
    },
    [view]
  )
  useEffect(() => {
    mounted.current = true
    // Each authenticated mount starts with no local selection and asks Main for current state.
    void Promise.resolve().then(() => {
      if (mounted.current) void read()
    })
    return () => {
      mounted.current = false
    }
    // Selection updates must not trigger automatic polling or another select request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <section className="space-y-3" aria-label="企业模型">
      {error && (
        <p role="alert" className="text-sm text-destructive">
          企业模型目录暂时无法核验，请刷新后重试。
        </p>
      )}
      {view && view.catalog.models.length === 0 && (
        <p className="text-sm text-muted-foreground">企业模型暂不可用，请联系管理员。</p>
      )}
      {view && view.catalog.models.length > 0 && (
        <>
          <label className="block space-y-1 text-sm">
            企业模型
            <select
              className="w-full rounded-md border bg-background px-3 py-2"
              disabled={busy || disabled}
              value={view.selectedModelId ?? ''}
              onChange={(event) => {
                if (event.target.value) void read(event.target.value)
              }}
            >
              <option value="" disabled>
                请选择模型
              </option>
              {view.catalog.models.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.displayName}
                </option>
              ))}
            </select>
          </label>
          <p className="text-sm text-muted-foreground">调用时将核验当前账户、模型权限和预算。</p>
        </>
      )}
      {view?.selection === 'MODEL_RESELECT_REQUIRED' && (
        <p role="alert" className="text-sm">
          原模型已不可用或配置已变更，请重新选择。
        </p>
      )}
      <button
        type="button"
        className="rounded-md border px-3 py-2 text-sm disabled:opacity-50"
        disabled={busy || disabled}
        onClick={() => void read()}
      >
        {busy ? '正在核验模型…' : '刷新企业模型'}
      </button>
    </section>
  )
}
