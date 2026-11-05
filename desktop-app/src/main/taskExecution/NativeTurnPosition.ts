import { z } from 'zod'

/** Actual native identity/result only; never a business closure receipt. */
export const nativeTurnPositionSchema = z
  .object({
    nativeThreadId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    nativeTurnId: z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/),
    nativeResult: z.enum(['COMPLETED', 'FAILED', 'INTERRUPTED'])
  })
  .strict()
export type NativeTurnPosition = z.infer<typeof nativeTurnPositionSchema>
