import {
  modelDiagnosticChannels,
  modelDiagnosticLaunchChannels,
  modelDiagnosticInputSchema,
  modelDiagnosticResultSchema
} from '../../shared/modelDiagnosticApi'
import type { AccountIpcScope } from '../auth/AccountIpcScope'
import type { NativeDiagnosticService } from './NativeDiagnosticService'

/** Sender/origin/account checks are owned by the current AccountIpcScope. */
export function registerNativeDiagnosticIpc(
  ipc: AccountIpcScope['ipc'],
  service: Pick<NativeDiagnosticService, 'execute'>,
  takeLaunch?: () => { operationId: string } | null
): void {
  for (const action of ['start', 'read', 'cancel'] as const)
    ipc.handle(modelDiagnosticChannels[action], async (_event, payload: unknown) =>
      modelDiagnosticResultSchema.parse(await service.execute(action, payload))
    )
  if (takeLaunch)
    ipc.handle(modelDiagnosticLaunchChannels.take, (_event, payload: unknown) => {
      if (payload !== null) return null
      const pending = takeLaunch()
      return pending === null ? null : modelDiagnosticInputSchema.parse(pending)
    })
}
