import { z } from 'zod'

export const modelDiagnosticCallCaseIds = [
  'connection',
  'chinese',
  'tools_request',
  'tools_result',
  'multi_turn_first',
  'multi_turn_second',
  'streaming'
] as const
export const modelDiagnosticCaseIds = [...modelDiagnosticCallCaseIds, 'input_limit'] as const
export const modelDiagnosticCaseStateSchema = z.enum([
  'PENDING',
  'RUNNING',
  'PASSED',
  'FAILED',
  'CANCELLED',
  'EXPIRED',
  'UNKNOWN',
  'NOT_RUN'
])
export const modelDiagnosticReasonSchema = z.enum([
  'EXACT_RESPONSE_MATCH',
  'ACTUAL_TOOL_EXECUTED',
  'TOOL_RESULT_MATCH',
  'CONTEXT_MATCH',
  'STREAM_DELTAS_OBSERVED',
  'LOCAL_INPUT_REJECTED',
  'RESPONSE_MISMATCH',
  'STREAM_DELTAS_MISSING',
  'NATIVE_FAILED',
  'NATIVE_INTERRUPTED',
  'ORIGINAL_OUTCOME_UNKNOWN',
  'CANCELLED',
  'EXPIRED',
  'PREVIOUS_CASE_NOT_PASSED'
])
