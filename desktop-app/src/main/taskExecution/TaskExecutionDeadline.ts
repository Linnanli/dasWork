import { z } from 'zod'

const uuid = z
  .string()
  .uuid()
  .refine((value) => value === value.toLowerCase())
const version = z
  .string()
  .regex(/^[1-9][0-9]{0,18}$/)
  .refine((value) => BigInt(value) <= 9223372036854775807n)

/** Server observation, never an execution permit. Main retains the original server clock values. */
export const taskExecutionDeadlineSchema = z
  .object({
    schemaVersion: z.literal(1),
    profile: z.literal('DESKTOP_TASK_EXECUTION_DEADLINE_V1'),
    taskId: uuid,
    taskVersion: version,
    generation: version,
    preparationOperationId: uuid,
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    enterpriseId: uuid,
    sessionRef: uuid,
    executionInstanceId: uuid,
    observedAt: z.string().datetime({ offset: true }),
    expiresAt: z.string().datetime({ offset: true }),
    executionAuthorized: z.literal(false),
    runtimeQualified: z.literal(false)
  })
  .strict()
  .refine((value) => Date.parse(value.expiresAt) > Date.parse(value.observedAt))

export type TaskExecutionDeadline = z.infer<typeof taskExecutionDeadlineSchema>
export type LocalTaskExecutionDeadline = Readonly<{
  original: Readonly<TaskExecutionDeadline>
  localExpiresAt: string
}>
