import { isAbsolute, join } from 'node:path'
import { z } from 'zod'
import type { CodexContextCatalogClient } from '@daswork/codex-app-server-client'
import type { SkillsExtraRootsSetParams } from '@daswork/codex-app-server-client/protocol/app-server-protocol/v2/SkillsExtraRootsSetParams'

const absolutePath = z.string().refine(isAbsolute)
const settingsSchema = z.object({
  include_instructions: z.boolean().optional(),
  bundled: z.object({ enabled: z.boolean().default(true) }).optional(),
  config: z
    .array(
      z
        .object({
          path: absolutePath.optional(),
          name: z.string().trim().min(1).optional(),
          enabled: z.boolean()
        })
        .refine((entry) => Boolean(entry.path) !== Boolean(entry.name))
    )
    .optional()
})

/** Main-owned skill discovery settings only; never a copy of provider or credential config. */
export const workbenchSkillsSchema = z.object({
  extraRoots: z.array(absolutePath).max(1),
  settings: settingsSchema
})
export type WorkbenchSkills = z.infer<typeof workbenchSkillsSchema> & SkillsExtraRootsSetParams

export function workbenchSkillsFromConfig(codexHome: string, skills: unknown): WorkbenchSkills {
  return {
    extraRoots: [absolutePath.parse(join(codexHome, 'skills'))],
    settings: settingsSchema.parse(skills ?? {})
  }
}

export function workbenchSkillsReader(
  codexHome: string,
  provider: Pick<CodexContextCatalogClient, 'readConfigForManagement'>
): (cwd: string, signal: AbortSignal) => Promise<WorkbenchSkills> {
  return async (cwd, signal) => {
    const response = await provider.readConfigForManagement({ cwd }, { signal })
    return workbenchSkillsFromConfig(codexHome, response.config.skills)
  }
}
