import {
  modelDiagnosticChannels,
  modelDiagnosticLaunchChannels,
  modelDiagnosticInputSchema,
  modelDiagnosticResultSchema,
  modelDiagnosticFailure,
  type DesktopModelDiagnosticApi,
  type ModelDiagnosticResult
} from '../shared/modelDiagnosticApi'

export function createModelDiagnosticBridge(
  invoke: (channel: string, payload: unknown) => Promise<unknown>,
  subscribe: (channel: string, callback: (payload: unknown) => void) => () => void = () => () => {}
): DesktopModelDiagnosticApi {
  const call = async (
    action: keyof typeof modelDiagnosticChannels,
    input: unknown
  ): Promise<ModelDiagnosticResult> => {
    const parsed = modelDiagnosticInputSchema.safeParse(input, { jitless: true })
    if (!parsed.success) return modelDiagnosticFailure('INVALID_REQUEST')
    try {
      return modelDiagnosticResultSchema.parse(
        await invoke(modelDiagnosticChannels[action], parsed.data),
        { jitless: true }
      )
    } catch {
      return modelDiagnosticFailure('UNAVAILABLE')
    }
  }
  return {
    takeLaunch: async () => {
      try {
        const raw = await invoke(modelDiagnosticLaunchChannels.take, null)
        return raw === null ? null : modelDiagnosticInputSchema.parse(raw, { jitless: true })
      } catch {
        return null
      }
    },
    onLaunch: (callback) =>
      subscribe(modelDiagnosticLaunchChannels.available, (payload) => {
        if (payload === true) callback()
      }),
    start: (input) => call('start', input),
    read: (input) => call('read', input),
    cancel: (input) => call('cancel', input)
  }
}
