import type { ZodType } from 'zod'
import { z } from 'zod'
import {
  enterpriseTaskChannels,
  enterpriseTaskRequestSchema,
  enterpriseTaskReadSchema,
  enterpriseTaskPrepareSchema,
  enterpriseTaskCleanupSchema,
  enterpriseTaskResultSchema,
  type DesktopEnterpriseTaskApi,
  type EnterpriseTaskResult
} from '../shared/enterpriseTaskApi'

export function createEnterpriseTaskBridge(
  invoke: (channel: string, payload: unknown) => Promise<unknown>
): DesktopEnterpriseTaskApi {
  const request = async <T>(
    channel: string,
    schema: ZodType<T>,
    input: T
  ): Promise<EnterpriseTaskResult> => {
    const parsed = schema.safeParse(input, { jitless: true })
    if (!parsed.success) return { ok: false, code: 'INVALID_REQUEST' }
    try {
      const result = enterpriseTaskResultSchema.safeParse(await invoke(channel, parsed.data), {
        jitless: true
      })
      return result.success ? result.data : { ok: false, code: 'NATIVE_UNAVAILABLE' }
    } catch {
      return { ok: false, code: 'NATIVE_UNAVAILABLE' }
    }
  }
  return {
    create: (input) => request(enterpriseTaskChannels.create, enterpriseTaskRequestSchema, input),
    list: () => request(enterpriseTaskChannels.list, z.object({}).strict(), {}),
    read: (input) => request(enterpriseTaskChannels.read, enterpriseTaskReadSchema, input),
    prepare: (input) => request(enterpriseTaskChannels.prepare, enterpriseTaskPrepareSchema, input),
    issueCredential: (input) =>
      request(enterpriseTaskChannels.issueCredential, enterpriseTaskPrepareSchema, input),
    credentialStatus: (input) =>
      request(enterpriseTaskChannels.credentialStatus, enterpriseTaskPrepareSchema, input),
    cleanupCredential: (input) =>
      request(enterpriseTaskChannels.cleanupCredential, enterpriseTaskCleanupSchema, input),
    credentialCleanupStatus: (input) =>
      request(enterpriseTaskChannels.credentialCleanupStatus, enterpriseTaskPrepareSchema, input)
  }
}
