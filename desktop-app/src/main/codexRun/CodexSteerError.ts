export type CodexSteerErrorCode =
  | 'session_inactive'
  | 'steer_result_unknown'
  | 'expected_turn_mismatch'
  | 'unsupported_active_turn_kind'
  | 'attachment_resolution_failed'
  | 'app_server_rejected'

export class CodexSteerError extends Error {
  constructor(
    readonly code: CodexSteerErrorCode,
    message: string
  ) {
    super(message)
    this.name = 'CodexSteerError'
  }
}
