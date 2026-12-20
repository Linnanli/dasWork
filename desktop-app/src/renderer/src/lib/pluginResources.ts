import { z } from 'zod'

function webUrl(value: string): boolean {
  const url = URL.parse(value)
  return !!url && !url.username && !url.password && ['https:', 'http:'].includes(url.protocol)
}

const activities = z.object({
  version: z.literal(1),
  resources: z
    .array(
      z.object({
        id: z.string().min(1),
        url: z.string().max(4096).refine(webUrl),
        activities: z.array(z.enum(['read', 'created', 'updated'])).min(1),
        title: z.string().optional(),
        mimeType: z.string().optional()
      })
    )
    .max(100)
})
const legacyFigma = z.object({
  file_key: z.string().min(1),
  file_url: z.string().max(4096).refine(webUrl),
  message: z.string().optional()
})

type Resource = { type: 'figma' | 'website'; title: string; url: string }
function describe(value: string, title?: string): Resource {
  const url = new URL(value)
  const figma = /(^|\.)figma\.com$/iu.test(url.hostname)
  return {
    type: figma ? 'figma' : 'website',
    title: title?.trim().slice(0, 256) || (figma ? 'Figma 设计文件' : url.hostname),
    url: url.href
  }
}

export function pluginResources(item: Record<string, unknown>): Resource[] {
  if (item.type !== 'mcpToolCall' || item.status !== 'completed' || item.error || !item.result)
    return []
  const result = item.result as {
    _meta?: Record<string, unknown>
    content?: unknown
    isError?: boolean
  }
  if (result.isError) return []
  const metadata = result._meta?.['openai/resourceActivities']
  if (metadata !== undefined) {
    const checked = activities.safeParse(metadata, { jitless: true })
    return checked.success
      ? checked.data.resources.map((resource) => describe(resource.url, resource.title))
      : []
  }
  // Older Figma tools returned the created file as JSON in a text block.
  // Never reinterpret a malformed activity declaration as a legacy result.
  const tool = String(item.tool).toLowerCase().replace(/_/gu, '-')
  if (!tool.endsWith('figma-create-new-file') || !Array.isArray(result.content)) return []
  for (const part of result.content) {
    if (part?.type !== 'text' || typeof part.text !== 'string' || part.text.length > 65536) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(part.text)
    } catch {
      continue
    }
    const file = legacyFigma.safeParse(parsed, { jitless: true })
    if (!file.success) continue
    const resource = describe(
      file.data.file_url,
      file.data.message?.match(/^File\s+"(.+)"\s+created successfully\.?$/u)?.[1]
    )
    if (resource.type === 'figma') return [resource]
  }
  return []
}
