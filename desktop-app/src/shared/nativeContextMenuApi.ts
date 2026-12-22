import { z } from 'zod'

// Column order in assets/sidebar-menu.png (Lucide, 32 px, dark and light ink).
export const nativeMenuIcons = [
  'pin',
  'folder',
  'edit',
  'archive',
  'copy',
  'trash',
  'new',
  'link',
  'window',
  'read',
  'fork',
  'section',
  'project',
  'remove',
  'settings',
  'sort',
  'organize',
  'check',
  'unpin'
] as const
const menuIcon = z.enum(nativeMenuIcons).optional()

const nativeContextMenuActionSchema = z
  .object({
    type: z.literal('action'),
    id: z.string().min(1).max(128),
    label: z.string().min(1).max(256),
    enabled: z.boolean().optional(),
    checked: z.boolean().optional(),
    icon: menuIcon,
    accelerator: z
      .string()
      .regex(/^(?:(?:CmdOrCtrl|Ctrl|Shift|Alt)\+){1,3}[A-Z]$/)
      .optional()
  })
  .strict()

const nativeContextMenuSeparatorSchema = z.object({ type: z.literal('separator') }).strict()

export const nativeContextMenuItemSchema = z.discriminatedUnion('type', [
  nativeContextMenuActionSchema,
  nativeContextMenuSeparatorSchema,
  z
    .object({
      type: z.literal('submenu'),
      icon: menuIcon,
      label: z.string().min(1).max(256),
      items: z
        .array(
          z.discriminatedUnion('type', [
            nativeContextMenuActionSchema,
            nativeContextMenuSeparatorSchema
          ])
        )
        .min(1)
        .max(512)
    })
    .strict()
])

export type NativeContextMenuItem = z.infer<typeof nativeContextMenuItemSchema>

export const nativeContextMenuRequestSchema = z
  .object({
    items: z.array(nativeContextMenuItemSchema).min(1).max(32),
    point: z
      .object({ x: z.number().int().min(0).max(65535), y: z.number().int().min(0).max(65535) })
      .strict()
      .optional()
  })
  .strict()

export type NativeContextMenuRequest = z.infer<typeof nativeContextMenuRequestSchema>

export const nativeContextMenuIpcChannels = {
  show: 'desktop:show-native-context-menu'
} as const

export type DesktopNativeContextMenuApi = {
  show(
    items: readonly NativeContextMenuItem[],
    point?: { x: number; y: number }
  ): Promise<string | null>
}
