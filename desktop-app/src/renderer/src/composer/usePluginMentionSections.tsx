import { FileIcon, PuzzleIcon } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import type { PluginMentionResult, PluginMentionSource } from '../../../shared/pluginConversation'
import {
  pluginMentionPrefix,
  type ComposerSuggestionItem,
  type ComposerSuggestionSection,
  type ComposerSuggestionSession
} from './composerSuggestionTypes'

type Search = { key: string; results: PluginMentionResult[]; error?: string }

function itemForMention(value: PluginMentionResult): ComposerSuggestionItem {
  const text =
    'insertText' in value
      ? value.insertText
      : '[' +
        value.title.replace(/[[\]\\]/gu, '\\$&') +
        '](' +
        value.url.replaceAll('(', '%28').replaceAll(')', '%29') +
        ')'
  return {
    id: pluginMentionPrefix + value.id,
    kind: 'context',
    icon: <FileIcon className="size-4" />,
    label: value.title,
    description: value.description ?? ('url' in value ? value.url : value.insertText),
    selection: { type: 'insert-text', value: text }
  }
}

// Opening @ discovers providers only. Typed content is sent solely to the
// provider the user chose, never broadcast to every installed server.
export function usePluginMentionSections(
  threadId: string,
  state: ComposerSuggestionSession
): ComposerSuggestionSection[] {
  const open = state.open && state.trigger === '@'
  const query = open ? state.query : ''
  const submenu =
    open && state.view.type === 'submenu' && state.view.id.startsWith(pluginMentionPrefix)
      ? state.view.id
      : undefined
  const [catalog, setCatalog] = useState<{ threadId: string; sources: PluginMentionSource[] }>()
  const [search, setSearch] = useState<Search>()
  const [attempt, retry] = useState(0)
  useEffect(() => {
    if (!open) return
    let visible = true
    void window.desktopApp?.pluginPages?.mentionSources?.({ threadId }).then(
      (sources) => {
        if (visible) setCatalog({ threadId, sources })
      },
      () => {
        if (visible) setCatalog({ threadId, sources: [] })
      }
    )
    return () => {
      visible = false
    }
  }, [open, threadId])
  const sourceId = submenu?.slice(pluginMentionPrefix.length)
  const key = JSON.stringify([threadId, sourceId, query, attempt])
  useEffect(() => {
    const api = window.desktopApp?.pluginPages
    if (!sourceId || !api?.searchMentions) return
    let visible = true
    const timer = setTimeout(() => {
      void api.searchMentions?.({ threadId, sourceId, query }).then(
        (results) => {
          if (visible) setSearch({ key, results })
        },
        () => {
          if (visible) setSearch({ key, results: [], error: '插件搜索失败，请检查连接或授权。' })
        }
      )
    }, 180)
    return () => {
      visible = false
      clearTimeout(timer)
    }
  }, [sourceId, threadId, query, key])

  return useMemo(() => {
    if (!open || catalog?.threadId !== threadId) return []
    const active = search?.key === key ? search : undefined
    const items = catalog.sources.flatMap((source): ComposerSuggestionItem[] => {
      const id = pluginMentionPrefix + source.id
      if (
        submenu ? id !== submenu : !source.title.toLowerCase().includes(query.trim().toLowerCase())
      )
        return []
      return [
        {
          id,
          label: source.title,
          description: source.detail,
          kind: 'submenu',
          icon: <PuzzleIcon className="size-4" />,
          selection: { type: 'submenu', submenuId: id },
          submenus: [
            {
              id,
              sections: [
                {
                  id,
                  label: source.title + ' · 输入以搜索',
                  items: active?.results.map(itemForMention) ?? [],
                  preFiltered: true,
                  loading: !active,
                  error: active?.error,
                  onRetry: () => retry((v) => v + 1),
                  placeholder:
                    active && !active.error && !active.results.length ? '未找到匹配内容' : undefined
                }
              ]
            }
          ]
        }
      ]
    })
    return items.length ? [{ id: 'plugin-search', label: '搜索插件内容', items }] : []
  }, [key, catalog, open, threadId, submenu, search, query])
}
