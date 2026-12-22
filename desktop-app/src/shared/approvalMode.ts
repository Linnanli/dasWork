import { z } from 'zod'

export const approvalModeKindSchema = z.enum(['request-approval', 'approve-for-me', 'full-access'])
export type ApprovalModeKind = z.infer<typeof approvalModeKindSchema>
