import { createContext, useCallback, useEffect, useRef, useState } from 'react'
import {
  defaultBrowserPreferences,
  type BrowserRuleLock,
  type BrowserManage,
  type BrowserSettings
} from '../../../../../shared/browserWorkspaceApi'

export const lockMessages: Record<BrowserRuleLock, string> = {
  managed: '由你的组织管理',
  configured: '已被浏览器配置阻止',
  network: '已被你的网络配置阻止',
  restricted: '已列入受限站点',
  otherRule: '已被其他网站规则阻止',
  access: '已阻止浏览此网站',
  unavailable: '暂时无法读取浏览器策略，请重新打开设置。'
}
export function mergeSettings(
  previous: BrowserSettings | undefined,
  next: BrowserSettings
): BrowserSettings {
  return next.policy || !previous?.policy ? next : { ...next, policy: previous.policy }
}

export type Command = BrowserManage['command']
export type Manage = (command: Command) => void
type SettingsState = {
  settings?: BrowserSettings
  error: string
  manage: Manage
  setSettings: (value: BrowserSettings) => void
}
export const BrowserPreferencesContext = createContext<{
  preferences: typeof defaultBrowserPreferences
  open: boolean
  setOpen: (open: boolean) => void
  changed: SettingsState['setSettings']
}>({
  preferences: defaultBrowserPreferences,
  open: false,
  setOpen: () => {},
  changed: () => {}
})

export function useBrowserSettings(open: boolean): SettingsState {
  const [settings, update] = useState<BrowserSettings>()
  const setSettings = useCallback(
    (next: BrowserSettings) => update((previous) => mergeSettings(previous, next)),
    []
  )
  const [error, setError] = useState('')
  const sequence = useRef(0)
  const manage = useCallback(
    (command: Command): void => {
      const browser = window.desktopApp?.workspace?.browser
      if (!browser?.manage) return
      const request = ++sequence.current
      void browser.manage({ version: 1, command }).then(
        (result) => {
          if (sequence.current !== request) return
          setSettings(result)
          setError(
            result.rejected
              ? lockMessages[result.rejected]
              : result.clearFailures?.length
                ? '未能清除' + result.clearFailures.join('、')
                : result.siteRules
                  ? ''
                  : '账号的浏览器设置暂时不可用。'
          )
        },
        () => {
          if (sequence.current === request) setError('浏览器设置操作失败，请检查设置后重试。')
        }
      )
    },
    [setSettings]
  )
  useEffect(() => {
    const refresh = (): void =>
      manage(open ? { action: 'preferences', includePolicy: true } : { action: 'preferences' })
    refresh()
    return window.desktopApp?.workspace?.browser?.onSettingsChanged?.(refresh)
  }, [manage, open])
  return { settings, manage, error, setSettings }
}
