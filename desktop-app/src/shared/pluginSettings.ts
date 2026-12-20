import { z } from 'zod'

const id = z.string().min(1).max(512)
const setting = z.union([z.string(), z.number(), z.boolean()])
const changes = z
  .record(id, setting)
  .refine((value) => Object.keys(value).length > 0 && JSON.stringify(value).length <= 256 * 1024)
export const pluginSettingsRequest = z
  .strictObject({ id, changes: changes.optional(), action: id.optional() })
  .refine((request) => !request.changes || !request.action)
export type PluginSettingsRequest = z.infer<typeof pluginSettingsRequest>

// Project only form controls and their effective values. Server descriptors,
// tool names and update schemas stay in Main.
export const pluginSettingDefinition = z
  .object({
    type: z.enum(['boolean', 'string', 'number', 'integer']),
    title: z.string().optional(),
    description: z.string().optional(),
    readOnly: z.boolean().optional(),
    writeOnly: z.literal(false).optional(),
    enum: z.array(z.string()).nonempty().optional(),
    minimum: z.number().optional(),
    maximum: z.number().optional(),
    multipleOf: z.number().positive().optional(),
    minLength: z.number().int().nonnegative().optional(),
    maxLength: z.number().int().nonnegative().optional(),
    pattern: z.string().optional()
  })
  .refine((field) => field.enum === undefined || field.type === 'string')

export type PluginSettingValue = z.infer<typeof setting>
export type PluginSettingField = z.infer<typeof pluginSettingDefinition> & {
  kind: 'property'
  key: string
  value: PluginSettingValue
}
export type PluginSettingItem =
  | PluginSettingField
  | {
      kind: 'tool'
      id: string
      title: string
      description?: string
    }
export type PluginSettingsForm = {
  groups: { title?: string; items: PluginSettingItem[] }[]
  message?: string
}
