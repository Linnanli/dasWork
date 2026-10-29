import type { PrivateSession } from '../auth/SessionStore'
import {
  modelDiagnosticFailure,
  modelDiagnosticInputSchema,
  modelDiagnosticResultSchema,
  type ModelDiagnosticResult,
  type ModelDiagnosticView
} from '../../shared/modelDiagnosticApi'
import type { NativeDiagnosticCaseJournal } from './NativeDiagnosticCaseJournal'
import type { NativeDiagnosticSuiteRunner } from './NativeDiagnosticSuiteRunner'
import type { NativeDiagnosticSuiteRun } from './NativeDiagnosticSuiteState'
import type { NativeDiagnosticReporter } from './NativeDiagnosticReporter'
import type { NativeDiagnosticSubmission } from './NativeDiagnosticOutcomeProof'

type Job = { controller: AbortController; done: Promise<void> }
/** Account-scoped orchestration. Refresh and recovery never create a process, Key claim or model call. */
export class NativeDiagnosticService {
  private readonly jobs = new Map<string, Job>()
  private stopped = false
  constructor(
    private readonly options: {
      journal: Pick<NativeDiagnosticCaseJournal, 'readSuite' | 'readSuiteSubmission'>
      runner: Pick<NativeDiagnosticSuiteRunner, 'run'>
      reporter: Pick<NativeDiagnosticReporter, 'submit' | 'recover'>
      session(): PrivateSession | null
      verifySession(): Promise<boolean>
    }
  ) {}

  async execute(action: 'start' | 'read' | 'cancel', raw: unknown): Promise<ModelDiagnosticResult> {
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
      let stored = await this.options.journal.readSuite(operationId)
      this.requireCurrent(session)
      if (stored && !this.owns(session!, stored)) return modelDiagnosticFailure('FORBIDDEN')
      if (action === 'cancel') {
        const job = this.jobs.get(operationId)
        job?.controller.abort()
        await job?.done
        this.requireCurrent(session)
        stored = await this.options.journal.readSuite(operationId)
        if (stored && !this.owns(session!, stored)) return modelDiagnosticFailure('FORBIDDEN')
      }
      if (action === 'start' && !stored && !this.jobs.has(operationId)) {
        if (this.jobs.size >= 4) return modelDiagnosticFailure('UNAVAILABLE')
        const controller = new AbortController()
        const job: Job = { controller, done: Promise.resolve() }
        this.jobs.set(operationId, job)
        job.done = Promise.resolve()
          .then(() =>
            this.options.runner.run(operationId, {
              signal: controller.signal,
              requireCurrent: () => this.requireCurrent(session)
            })
          )
          .then(async (run) => {
            this.requireCurrent(session)
            if (!this.owns(session!, run)) throw new Error('Original diagnostic account changed')
            await this.options.reporter.submit(operationId, () => this.requireCurrent(session))
          })
          .catch(() => undefined)
          .finally(() => {
            if (this.jobs.get(operationId) === job) this.jobs.delete(operationId)
          })
      }
      const submission =
        stored && stored.state !== 'RUNNING' && !this.jobs.has(operationId)
          ? await this.options.reporter.recover(operationId, () => this.requireCurrent(session))
          : stored
            ? await this.options.journal.readSuiteSubmission(operationId)
            : null
      this.requireCurrent(session)
      const view = stored
        ? this.view(stored, submission)
        : this.jobs.has(operationId)
          ? this.preparing(operationId)
          : null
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
    for (const job of this.jobs.values()) job.controller.abort()
  }
  async shutdown(): Promise<void> {
    this.revoke()
    await Promise.allSettled([...this.jobs.values()].map((job) => job.done))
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
  private preparing(operationId: string): ModelDiagnosticView {
    return {
      operationId,
      checkId: null,
      state: 'PREPARING',
      startedAt: null,
      completedAt: null,
      runtimeClosed: false,
      recoveryRequired: false,
      resultSubmission: 'NOT_SUBMITTED',
      providerStopped: 'UNKNOWN',
      costState: 'NOT_EVALUATED',
      productionQualified: false,
      cases: []
    }
  }
  private view(
    run: NativeDiagnosticSuiteRun,
    submission: NativeDiagnosticSubmission | null
  ): ModelDiagnosticView {
    const recovering = run.state === 'RUNNING' && !this.jobs.has(run.config.operationId)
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
          ? this.jobs.has(run.config.operationId)
            ? 'SUBMITTING'
            : 'UNKNOWN'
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
