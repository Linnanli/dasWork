import { useEffect, useId, useState, type FormEvent } from 'react'
import { ChevronDownIcon, ChevronUpIcon } from 'lucide-react'
import type { PluginEntry } from '../../../../shared/pluginPages'
import type {
  PluginSettingField,
  PluginSettingValue,
  PluginSettingsForm,
  PluginSettingsRequest
} from '../../../../shared/pluginSettings'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import {
  WorkbenchActivation,
  WorkbenchPluginFrame,
  WorkbenchSettingsEntries
} from './WorkbenchPlugins'

export function PluginSettingsSection({ pluginId }: { pluginId: string }): React.JSX.Element {
  return (
    <WorkbenchSettingsEntries pluginId={pluginId}>
      {(entries) => <PluginSettingsList key={pluginId} entries={entries} />}
    </WorkbenchSettingsEntries>
  )
}

function PluginSettingsList({ entries }: { entries: PluginEntry[] }): React.JSX.Element {
  const [selected, setSelected] = useState<string>()
  // Main resets the workbench thread on invalidation. A replacement plugin
  // with the same id must not receive an edit prepared on the old connection.
  useEffect(() => window.desktopApp.pluginPages?.onInvalidate(() => setSelected(undefined)), [])
  return (
    <section className="mb-8 px-[var(--detail-page-inline-inset)]">
      <h2 className="mb-2 text-sm font-medium">插件设置</h2>
      {entries.map((entry) => {
        const expanded = entry.id === selected
        const close = (): void => setSelected(undefined)
        return (
          <div key={entry.id} className="border-b border-border/70 py-1">
            <Button
              className="w-full justify-between px-1"
              variant="ghost"
              aria-expanded={expanded}
              onClick={() => setSelected(expanded ? undefined : entry.id)}
            >
              <span className="min-w-0 truncate">{entry.title}</span>
              {expanded ? <ChevronUpIcon /> : <ChevronDownIcon />}
            </Button>
            {expanded && (
              <WorkbenchActivation visible>
                {(visible) =>
                  entry.settingsForm ? (
                    <SettingsForm id={entry.id} />
                  ) : (
                    <div className="my-2 h-[55vh] overflow-hidden rounded-xl border">
                      <WorkbenchPluginFrame entry={entry} visible={visible} onClose={close} />
                    </div>
                  )
                }
              </WorkbenchActivation>
            )}
          </div>
        )
      })}
    </section>
  )
}

function SettingsForm({ id }: { id: string }): React.JSX.Element {
  const [form, setForm] = useState<PluginSettingsForm>()
  const [changes, setChanges] = useState<Record<string, PluginSettingValue>>({})
  const [pending, setPending] = useState(true)
  const [error, setError] = useState<string>()
  const dirty = Object.keys(changes).length > 0
  const update = (field: PluginSettingField, value: PluginSettingValue): void => {
    setChanges((current) => {
      const next = { ...current, [field.key]: value }
      if (value === field.value) delete next[field.key]
      return next
    })
  }
  const request = async (input: PluginSettingsRequest): Promise<void> => {
    setPending(true)
    setError(undefined)
    try {
      const api = window.desktopApp.pluginPages
      if (!api?.settings) throw Error('PLUGIN_SETTINGS_UNAVAILABLE')
      const next = await api.settings(input)
      setForm(next)
      setChanges({})
    } catch (error) {
      const approval =
        error instanceof Error && error.message.includes('PLUGIN_TOOL_APPROVAL_REQUIRED')
      setError(
        approval
          ? '当前策略要求确认，请在对话中调用此工具。'
          : input.action || input.changes
            ? '无法确认操作结果，请重新读取设置。'
            : '无法读取插件设置。'
      )
    } finally {
      setPending(false)
    }
  }
  useEffect(() => {
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled) void request({ id })
    })
    return () => {
      cancelled = true
    }
  }, [id])

  const save = (event: FormEvent): void => {
    event.preventDefault()
    if (dirty && !pending && !error) void request({ id, changes })
  }

  return (
    <form onSubmit={save} aria-label="插件设置" aria-busy={pending} className="space-y-3 px-1 py-2">
      {form?.groups.map((group, index) => (
        <fieldset key={index} disabled={pending || !!error} className="space-y-3">
          {group.title && <legend className="text-sm font-medium">{group.title}</legend>}
          {group.items.map((item) =>
            item.kind === 'property' ? (
              <SettingControl
                key={item.key}
                field={item}
                value={Object.hasOwn(changes, item.key) ? changes[item.key] : item.value}
                onChange={(value) => update(item, value)}
              />
            ) : (
              <div key={item.id} className="flex items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">{item.description}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={dirty || pending || !!error}
                  onClick={() => void request({ id, action: item.id })}
                >
                  {item.title}
                </Button>
              </div>
            )
          )}
        </fieldset>
      ))}
      <div className="flex items-center justify-end gap-2">
        {error ? (
          <>
            <span className="text-sm text-destructive" role="alert">
              {error}
            </span>
            <Button variant="outline" size="sm" type="button" onClick={() => void request({ id })}>
              重新读取
            </Button>
          </>
        ) : (
          <>
            <span className="text-xs text-muted-foreground" role="status">
              {pending ? '正在处理…' : dirty ? '' : form?.message}
            </span>
            {dirty && (
              <Button size="sm" type="submit" disabled={pending}>
                保存设置
              </Button>
            )}
          </>
        )}
      </div>
    </form>
  )
}

function SettingControl({
  field,
  value,
  onChange
}: {
  field: PluginSettingField
  value: PluginSettingValue
  onChange: (value: PluginSettingValue) => void
}): React.JSX.Element {
  const id = useId()
  const numeric = field.type === 'integer' || field.type === 'number'
  return (
    <div className="flex min-w-0 items-center justify-between gap-4">
      <label htmlFor={id} className="flex min-w-0 flex-col gap-1 text-sm">
        <span>{field.title || field.key}</span>
        {field.description && (
          <span className="text-xs text-muted-foreground">{field.description}</span>
        )}
      </label>
      {field.type === 'boolean' ? (
        <Switch
          id={id}
          disabled={field.readOnly}
          checked={value === true}
          onCheckedChange={onChange}
        />
      ) : field.enum ? (
        <select
          id={id}
          disabled={field.readOnly}
          value={String(value)}
          onChange={(event) => onChange(event.currentTarget.value)}
          className="h-8 max-w-1/2 rounded-lg border bg-background px-2 text-sm focus-visible:ring-2 focus-visible:ring-ring"
        >
          {field.enum.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
      ) : (
        <Input
          id={id}
          type={numeric ? 'number' : 'text'}
          disabled={field.readOnly}
          value={String(value)}
          required={numeric || !!field.minLength}
          min={field.minimum}
          max={field.maximum}
          step={numeric ? (field.multipleOf ?? (field.type === 'integer' ? 1 : 'any')) : undefined}
          minLength={field.minLength}
          maxLength={field.maxLength}
          pattern={field.pattern}
          className="h-8 max-w-1/2"
          onChange={({ currentTarget: input }) =>
            onChange(numeric && input.value ? input.valueAsNumber : input.value)
          }
        />
      )}
    </div>
  )
}
