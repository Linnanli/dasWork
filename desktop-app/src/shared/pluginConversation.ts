import { z } from 'zod'

export type PluginMentionSource = { id: string; title: string; detail?: string }
export type PluginMentionResult = {
  id: string
  title: string
  description?: string
} & ({ url: string } | { insertText: string })
export type PluginRecommendation = {
  pluginId: string
  marketplaceId: string
  title: string
  description?: string
}

// This payload cannot select an instruction role or a native context key.
// Bound it before IPC and again when accepting a persisted queued message.
export const pluginConversationContextSchema = z
  .array(
    z.strictObject({
      source: z.string().trim().min(1).max(200),
      value: z.string().min(1).max(32768)
    })
  )
  .max(8)
  .refine((entries) => entries.reduce((n, x) => n + x.value.length, 0) <= 65536)
export type PluginConversationContext = z.infer<typeof pluginConversationContextSchema>
