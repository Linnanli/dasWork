import { z } from 'zod'

import { isSingleProjectEmoji } from './projectDetails'
import {
  projectIconColors,
  projectIconNames,
  type LocalProjectSelection,
  type ProjectIconStyle,
  type ProjectSelection
} from './projectTypes'

const localSelection = z.object({ projectKind: z.literal('local'), projectId: z.string().min(1) })
const pathSelection = z.object({
  projectKind: z.literal('path'),
  path: z.string().min(1),
  hostId: z.literal('local').optional()
})

export const localProjectSelectionSchema = z.discriminatedUnion('projectKind', [
  localSelection,
  pathSelection
]) satisfies z.ZodType<LocalProjectSelection>

export const projectSelectionSchema = z.discriminatedUnion('projectKind', [
  localSelection,
  z.object({
    projectKind: z.literal('remote'),
    projectId: z.string().min(1),
    hostId: z.string().min(1)
  }),
  pathSelection,
  z.object({ projectKind: z.literal('projectless') })
]) satisfies z.ZodType<ProjectSelection>

const projectIconSchema = z.union([
  z.object({ name: z.enum(projectIconNames), color: z.enum(projectIconColors) }).strict(),
  z.object({ emoji: z.string().refine(isSingleProjectEmoji) }).strict()
]) satisfies z.ZodType<ProjectIconStyle>

const sourceRoot = z
  .string()
  .min(1)
  .refine((value) => !value.includes('\0'))
const sourceRoots = z.array(sourceRoot).min(1)
const projectDetails = z.object({
  name: z.string().trim().min(1),
  sourceRoots,
  defaultCwd: sourceRoot,
  icon: projectIconSchema.optional()
})

export const projectCreateLocalPayloadSchema = projectDetails.extend({
  name: z.string().trim().optional(),
  operationId: z.string().uuid().optional(),
  defaultCwd: sourceRoot.optional()
})

export const projectEditLocalPayloadSchema = projectDetails.extend({
  selection: localProjectSelectionSchema,
  // Preserve legacy directory labels verbatim when checking for concurrent edits.
  expected: projectDetails.extend({ name: z.string() })
})

export const projectRevealPayloadSchema = z.object({
  selection: localProjectSelectionSchema,
  source: sourceRoot.optional()
})

export type ProjectEditLocalPayload = z.infer<typeof projectEditLocalPayloadSchema>
export type ProjectRevealPayload = z.infer<typeof projectRevealPayloadSchema>

export const projectCreateBlankPayloadSchema = z.object({
  operationId: z.string().uuid(),
  icon: projectIconSchema.optional(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .refine((name) => name !== '.' && name !== '..', {
      message: 'Project name cannot be "." or ".."'
    })
    .refine((name) => !/[\\/]/.test(name) && !name.includes('\0'), {
      message: 'Project name cannot contain path separators'
    })
})

export const projectCreateRemotePayloadSchema = z.object({
  hostId: z.string().min(1),
  label: z.string().trim().min(1),
  remotePath: z
    .string()
    .trim()
    .min(1)
    .refine(
      (path) => path.startsWith('/') && !path.includes('\0') && !/[\r\n]/u.test(path),
      'Remote project path must be an absolute POSIX path'
    ),
  terminalCommand: z
    .string()
    .trim()
    .min(1)
    .max(1024)
    .refine(
      (command) =>
        !command.includes('\0') &&
        !/[\r\n]/u.test(command) &&
        (command.startsWith('/') || /^[A-Za-z0-9._+-]+$/u.test(command)),
      'Terminal command must be an executable name or absolute POSIX path'
    )
    .optional()
})

export const projectRenamePayloadSchema = z.discriminatedUnion('projectKind', [
  z.object({
    projectKind: z.literal('local'),
    projectId: z.string().min(1),
    label: z.string().trim().min(1)
  }),
  z.object({
    projectKind: z.literal('remote'),
    projectId: z.string().min(1),
    label: z.string().trim().min(1)
  }),
  z.object({
    projectKind: z.literal('path'),
    path: z.string().min(1),
    label: z.string().trim().min(1)
  })
])

export const projectSelectPayloadSchema = projectSelectionSchema
