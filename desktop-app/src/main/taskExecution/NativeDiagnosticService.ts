import type { PrivateSession } from '../auth/SessionStore'
import {
  modelDiagnosticFailure,
  modelDiagnosticInputSchema,
  modelDiagnosticResultSchema,
  type ModelDiagnosticResult,
  type ModelDiagnosticView
} from '../../shared/modelDiagnosticApi'
import type { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import type { NativeDiagnosticSuiteRun } from './NativeDiagnosticSuiteState'
import type { NativeDiagnosticReporter } from './NativeDiagnosticReporter'
import type { NativeDiagnosticSubmission } from './NativeDiagnosticOutcomeProof'

/** Account-scoped orchestration. Refresh and recovery never create a process, Key claim or model call. */
export class NativeDiagnosticService {
  private stopped = false
  constructor(
    private readonly options: {
      journal: Pick<NativeDiagnosticCaseJournal, 'readSuite' | 'readSuiteSubmission'>
      reporter: Pick<NativeDiagnosticReporter, 'recover'>
      session(): PrivateSession | null
      verifySession(): Promise<boolean>
    }
  ) {}

  async execute(action: 'read' | 'cancel', raw: unknown): Promise<ModelDiagnosticResult> {
    if (action !== 'read' && action !== 'cancel') return modelDiagnosticFailure('INVALID_REQUEST')
    const input = modelDiagnosticInputSchema.safeParse(raw)
    if (!input.success) return modelDiagnosticFailure('INVALID_REQUEST')
    const session = this.options.session()
    try {
      this.requireCurrent(session)
    } catch {
      return modelDiagnosticFailure('FORBIDDEN')
    }
    try {
      if (!(await this.options.verifySession())) return modelDiagnosticFailure('FORBIDDEN')
      this.requireCurrent(session)
      const { operationId } = input.data
      const stored = await this.options.journal.readSuite(operationId)
      this.requireCurrent(session)
      if (stored && !this.owns(session!, stored)) return modelDiagnosticFailure('FORBIDDEN')
      // There is no live suite after startup is removed. Cancel only reads the original
      // record; an unconfirmed historical process must not be fabricated as cancelled.
      const submission =
        stored && stored.state !== 'RUNNING'
          ? await this.options.reporter.recover(operationId, () => this.requireCurrent(session))
          : stored
            ? await this.options.journal.readSuiteSubmission(operationId)
            : null
      this.requireCurrent(session)
      const view = stored ? this.view(stored, submission) : null
      return view
        ? modelDiagnosticResultSchema.parse({ ok: true, view })
        : modelDiagnosticFailure('UNAVAILABLE')
    } catch {
      return modelDiagnosticFailure('UNAVAILABLE')
    }
  }

  /** Called synchronously on account change, expiry and workbench disposal. */
  revoke(): void {
    this.stopped = true
  }
  async shutdown(): Promise<void> {
    this.revoke()
  }

  private requireCurrent(original: PrivateSession | null): void {
    const current = this.options.session()
    if (
      this.stopped ||
      !original ||
      !current ||
      current.purpose !== 'NORMAL' ||
      current.user.role !== 'ENTERPRISE_ADMIN' ||
      current.user.state !== 'ACTIVE' ||
      Date.parse(current.expiresAt) <= Date.now() ||
      ['baseUrl', 'enterpriseId', 'sessionRef', 'token', 'expiresAt'].some(
        (key) => original[key as keyof PrivateSession] !== current[key as keyof PrivateSession]
      ) ||
      original.user.id !== current.user.id
    )
      throw new Error('Current diagnostic administrator unavailable')
  }
  private owns(session: PrivateSession, run: NativeDiagnosticSuiteRun): boolean {
    return (
      session.enterpriseId === run.config.enterpriseId && session.user.id === run.config.subjectId
    )
  }
  private view(
    run: NativeDiagnosticSuiteRun,
    submission: NativeDiagnosticSubmission | null
  ): ModelDiagnosticView {
    const recovering = run.state === 'RUNNING'
    return {
      operationId: run.config.operationId,
      checkId: run.config.checkId,
      state: recovering ? 'UNKNOWN' : run.state,
      startedAt: run.startedAt,
      completedAt: run.completedAt,
      runtimeClosed: run.runtimeClosed,
      recoveryRequired: recovering,
      resultSubmission: submission?.receipt
        ? 'CONFIRMED'
        : submission
          ? 'UNKNOWN'
          : 'NOT_SUBMITTED',
      providerStopped: run.providerStopped,
      costState: run.costState,
      productionQualified: run.productionQualified,
      cases: run.cases.map((item) => ({
        caseId: item.caseId,
        state: recovering && item.state === 'RUNNING' ? 'UNKNOWN' : item.state,
        reason: recovering && item.state === 'RUNNING' ? 'ORIGINAL_OUTCOME_UNKNOWN' : item.reason
      }))
    }
  }
}
