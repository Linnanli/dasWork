import { createHash, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import type { ExecutionIdentity } from './ExecutionIdentity'
import {
  nativeDiagnosticBootstrapInputSchema,
  nativeDiagnosticBootstrapConfigSchema,
  type NativeDiagnosticBootstrapConfig
} from './NativeDiagnosticBootstrap'
import { nativeDiagnosticKeyDeliverySchema } from './NativeDiagnosticKeyClaim'
import { NativeDiagnosticKeyDelivery } from './NativeDiagnosticKeyDelivery'
import {
  NativeDiagnosticCaseJournal,
  type NativeDiagnosticCaseEntry,
  type NativeDiagnosticCaseOriginal
} from './NativeDiagnosticCaseJournal'
import { NativeDiagnosticConfirmation } from './NativeDiagnosticConfirmation'
import { NativeDiagnosticCaseExecutor } from './NativeDiagnosticCaseExecutor'
import {
  NativeDiagnosticRuntime,
  NativeDiagnosticInputLimitError,
  nativeDiagnosticInputLimitBytes,
  type NativeDiagnosticTurnResult
} from './NativeDiagnosticRuntime'
import {
  initialNativeDiagnosticCases,
  type NativeDiagnosticCaseOutcome,
  type NativeDiagnosticSuiteRun
} from './NativeDiagnosticSuiteState'
import type { NativeCreationPaths } from './NativeCreation'
import type {
  NativeDiagnosticTools,
  NativeDiagnosticToolSession
} from '../appTools/NativeDiagnosticTools'

type Identity = Pick<
  ExecutionIdentity,
  | 'readNativeDiagnosticBootstrap'
  | 'readNativeDiagnosticKeyDelivery'
  | 'claimNativeDiagnosticKey'
  | 'findNativeDiagnosticHold'
  | 'confirmNativeDiagnosticCase'
  | 'readNativeDiagnosticCaseConfirmation'
>
type Context = { signal: AbortSignal; requireCurrent(): void }
type TerminalState = Exclude<NativeDiagnosticSuiteRun['state'], 'RUNNING'>
class SuiteStopped extends Error {
  constructor(readonly state: TerminalState) {
    super('Original diagnostic suite stopped')
  }
}

/** Fixed suite V1 through the production Main runtime. It cannot qualify a model or price a call. */
export class NativeDiagnosticSuiteRunner {
  constructor(
    private readonly options: {
      root: string
      journal: NativeDiagnosticCaseJournal
      identity: Identity
      tools: NativeDiagnosticTools
      paths: NativeCreationPaths
      inherited: NodeJS.ProcessEnv
    }
  ) {}

  async run(rawOperationId: string, context: Context): Promise<NativeDiagnosticSuiteRun> {
    const { operationId } = nativeDiagnosticBootstrapInputSchema.parse({
      operationId: rawOperationId
    })
    const { journal, identity } = this.options
    context.requireCurrent()
    if (context.signal.aborted) throw new Error('Diagnostic suite cancelled')
    if (await journal.readSuite(operationId))
      throw new Error('Original diagnostic suite already attempted')
    const config = nativeDiagnosticBootstrapConfigSchema.parse(
      await identity.readNativeDiagnosticBootstrap({ operationId })
    )
    const delivery = nativeDiagnosticKeyDeliverySchema.parse(
      await identity.readNativeDiagnosticKeyDelivery({ operationId })
    )
    context.requireCurrent()
    if (
      context.signal.aborted ||
      config.operationId !== operationId ||
      delivery.state !== 'AVAILABLE' ||
      delivery.operationId !== config.operationId ||
      delivery.checkId !== config.checkId ||
      delivery.fingerprint !== config.authenticatedKeyFingerprint ||
      Date.parse(delivery.nativeExpiresAt) <= Date.now() ||
      Date.parse(delivery.expiresAt) <= Date.now() ||
      Date.parse(config.expiresAt) <= Date.now()
    )
      throw new Error('Original diagnostic delivery unavailable')
    await journal.reserveSuite({
      schemaVersion: 1,
      config,
      expiresAt: delivery.nativeExpiresAt,
      startedAt: new Date().toISOString(),
      completedAt: null,
      nativeThreadId: null,
      state: 'RUNNING',
      failureStage: null,
      runtimeClosed: false,
      upstreamSendCount: null,
      providerStopped: 'UNKNOWN',
      costState: 'NOT_EVALUATED',
      runtimeQualified: false,
      productionQualified: false,
      cases: initialNativeDiagnosticCases()
    })
    const deadline = AbortSignal.timeout(
      Math.max(1, Date.parse(delivery.nativeExpiresAt) - Date.now())
    )
    const lost = new AbortController(),
      watchStop = new AbortController()
    const signal = AbortSignal.any([context.signal, deadline, lost.signal])
    let authorityExpiresAt = Date.parse(config.expiresAt)
    const current = (): void => {
      context.requireCurrent()
      if (signal.aborted || Date.now() >= authorityExpiresAt)
        throw new Error('Original diagnostic authority unavailable')
    }
    const watcher = this.watch(config, AbortSignal.any([signal, watchStop.signal]), (fresh) => {
      authorityExpiresAt = Date.parse(fresh.expiresAt)
    }).catch(() => {
      if (!watchStop.signal.aborted && !signal.aborted) lost.abort()
    })
    let runtime: NativeDiagnosticRuntime | undefined, tool: NativeDiagnosticToolSession | undefined
    let state: TerminalState = 'UNKNOWN',
      stage: NativeDiagnosticSuiteRun['failureStage'] = 'SETUP',
      runtimeClosed = false
    try {
      current()
      tool = this.options.tools.open({
        operationId,
        expiresAt: delivery.nativeExpiresAt,
        signal,
        requireCurrent: current
      })
      runtime = await NativeDiagnosticRuntime.start(
        this.options.root,
        this.options.paths,
        this.options.inherited,
        { config, delivery, signal, tool, requireCurrent: current }
      )
      await journal.bindSuiteThread(operationId, runtime.id)
      stage = 'KEY_DELIVERY'
      const claimed = await new NativeDiagnosticKeyDelivery(identity, journal).claim(
        config,
        { signal, requireCurrent: current },
        (metadata, material, claimSignal) => runtime!.consume(metadata, material, claimSignal)
      )
      if (claimed.delivery !== 'CONSUMED') throw new SuiteStopped('UNKNOWN')
      current()
      stage = 'SUITE'
      await this.execute(
        config,
        delivery.nativeExpiresAt,
        runtime,
        tool,
        { signal, requireCurrent: current },
        deadline,
        context.signal
      )
      state = 'PASSED'
      stage = null
    } catch (error) {
      state = context.signal.aborted
        ? 'CANCELLED'
        : deadline.aborted
          ? 'EXPIRED'
          : error instanceof SuiteStopped
            ? error.state
            : 'UNKNOWN'
    } finally {
      watchStop.abort()
      try {
        await runtime?.close()
        runtimeClosed = runtime !== undefined
      } catch {
        state = 'UNKNOWN'
        stage = 'CLOSE'
      }
      tool?.close()
      await watcher
    }
    return journal.finishSuite(operationId, state, stage, runtimeClosed)
  }

  private async watch(
    config: NativeDiagnosticBootstrapConfig,
    signal: AbortSignal,
    accept: (fresh: NativeDiagnosticBootstrapConfig) => void
  ): Promise<void> {
    while (!signal.aborted) {
      await delay(2000, undefined, { signal })
      const fresh = await this.options.identity.readNativeDiagnosticBootstrap({
        operationId: config.operationId
      })
      if (signal.aborted) return
      if (
        Object.entries(config).some(
          ([key, value]) =>
            !['issuedAt', 'expiresAt'].includes(key) &&
            fresh[key as keyof NativeDiagnosticBootstrapConfig] !== value
        )
      )
        throw new Error('Diagnostic source changed')
      accept(fresh)
    }
  }

  private async execute(
    config: NativeDiagnosticBootstrapConfig,
    expiresAt: string,
    runtime: NativeDiagnosticRuntime,
    tool: NativeDiagnosticToolSession,
    context: Context,
    deadline: AbortSignal,
    caller: AbortSignal
  ): Promise<void> {
    const { journal, identity } = this.options
    const executor = new NativeDiagnosticCaseExecutor(
      journal,
      new NativeDiagnosticConfirmation(journal, identity)
    )
    const original: Omit<NativeDiagnosticCaseOriginal, 'caseId'> = {
      operationId: config.operationId,
      nativeThreadId: runtime.id,
      serviceId: config.serviceId,
      gatewayId: config.gatewayId,
      authenticatedKeyFingerprint: config.authenticatedKeyFingerprint,
      executionInstanceId: config.executionInstanceId,
      sessionRef: config.sessionRef,
      expiresAt
    }
    const begin = async (
      caseId: NativeDiagnosticCaseOutcome['caseId']
    ): Promise<NativeDiagnosticCaseOutcome> => {
      context.requireCurrent()
      const outcome: NativeDiagnosticCaseOutcome = {
        ...initialNativeDiagnosticCases().find((item) => item.caseId === caseId)!,
        state: 'RUNNING',
        startedAt: new Date().toISOString()
      }
      await journal.recordSuiteCase(config.operationId, outcome)
      return outcome
    }
    const failure = (turn?: NativeDiagnosticTurnResult): TerminalState =>
      caller.aborted
        ? 'CANCELLED'
        : deadline.aborted
          ? 'EXPIRED'
          : turn?.status === 'interrupted'
            ? 'CANCELLED'
            : turn?.status === 'failed'
              ? 'FAILED'
              : 'UNKNOWN'
    const finish = async (
      outcome: NativeDiagnosticCaseOutcome,
      state: TerminalState,
      reason: NativeDiagnosticCaseOutcome['reason'],
      turn?: NativeDiagnosticTurnResult
    ): Promise<void> => {
      const entry =
        outcome.caseId === 'input_limit'
          ? null
          : await journal.read(config.operationId, outcome.caseId)
      await journal.recordSuiteCase(
        config.operationId,
        this.outcome(outcome, state, reason, entry, turn)
      )
    }
    const plain = async (
      caseId: Exclude<NativeDiagnosticCaseOriginal['caseId'], 'tools_request' | 'tools_result'>,
      prompt: string,
      expected: string,
      reason: NativeDiagnosticCaseOutcome['reason']
    ): Promise<void> => {
      const outcome = await begin(caseId)
      let observed: NativeDiagnosticTurnResult | undefined
      try {
        await executor.run(
          { ...original, caseId },
          context.signal,
          context.requireCurrent,
          (callbacks) =>
            runtime.turn(prompt, callbacks).then((turn) => {
              observed = turn
              return turn
            })
        )
      } catch {
        const state = failure(observed)
        await finish(outcome, state, this.failureReason(state, observed), observed)
        throw new SuiteStopped(state)
      }
      const matches = observed!.text.trim() === expected
      const streamed = caseId !== 'streaming' || observed!.textDeltaCount > 0
      await finish(
        outcome,
        matches && streamed ? 'PASSED' : 'FAILED',
        !matches ? 'RESPONSE_MISMATCH' : !streamed ? 'STREAM_DELTAS_MISSING' : reason,
        observed
      )
      if (!matches || !streamed) throw new SuiteStopped('FAILED')
    }
    const connection = `DASWORK_CONNECTION_${randomUUID()}`
    await plain(
      'connection',
      `Reply with exactly this text and nothing else: ${connection}`,
      connection,
      'EXACT_RESPONSE_MATCH'
    )
    const chinese = `中文诊断通过_${randomUUID()}`
    await plain(
      'chinese',
      `请只输出以下中文文本，不要添加标点或解释：${chinese}`,
      chinese,
      'EXACT_RESPONSE_MATCH'
    )
    const request = await begin('tools_request'),
      result = await begin('tools_result')
    let observed: NativeDiagnosticTurnResult | undefined
    try {
      await executor.runToolRoundTrip(
        original,
        context.signal,
        context.requireCurrent,
        (callbacks) =>
          runtime
            .turn(
              `Call daswork_app.native_diagnostic_echo exactly once with challenge ${tool.challenge}. Then reply with only its exact result.`,
              callbacks
            )
            .then((turn) => {
              observed = turn
              return turn
            })
      )
    } catch {
      const requestEntry = await journal.read(config.operationId, 'tools_request')
      const requestPassed = tool.completed && requestEntry?.state === 'CONFIRMED'
      await finish(
        request,
        requestPassed ? 'PASSED' : failure(observed),
        requestPassed ? 'ACTUAL_TOOL_EXECUTED' : this.failureReason(failure(observed), observed),
        observed
      )
      await finish(
        result,
        failure(observed),
        this.failureReason(failure(observed), observed),
        observed
      )
      throw new SuiteStopped(failure(observed))
    }
    await finish(request, 'PASSED', 'ACTUAL_TOOL_EXECUTED', observed)
    const toolMatched = tool.completed && observed!.text.trim() === tool.expectedResult
    await finish(
      result,
      toolMatched ? 'PASSED' : 'FAILED',
      toolMatched ? 'TOOL_RESULT_MATCH' : 'RESPONSE_MISMATCH',
      observed
    )
    if (!toolMatched) throw new SuiteStopped('FAILED')
    const memory = randomUUID()
    await plain(
      'multi_turn_first',
      `Remember the diagnostic secret ${memory} for the next message. Reply with exactly MEMORY_SAVED.`,
      'MEMORY_SAVED',
      'EXACT_RESPONSE_MATCH'
    )
    await plain(
      'multi_turn_second',
      'What was the diagnostic secret in my previous message? Reply with only that secret.',
      memory,
      'CONTEXT_MATCH'
    )
    const stream = `DASWORK_STREAM_${randomUUID()}`
    await plain(
      'streaming',
      `Reply with exactly this text and nothing else: ${stream}`,
      stream,
      'STREAM_DELTAS_OBSERVED'
    )
    const input = await begin('input_limit')
    let unexpectedCallback = false,
      rejectedLocally = false
    try {
      await runtime.turn('x'.repeat(nativeDiagnosticInputLimitBytes + 1), {
        signal: context.signal,
        onKnownTurn: async () => {
          unexpectedCallback = true
          throw new Error('Unexpected native turn')
        },
        onTerminal: () => {
          unexpectedCallback = true
        }
      })
    } catch (error) {
      rejectedLocally = error instanceof NativeDiagnosticInputLimitError && !unexpectedCallback
    }
    const inputState = rejectedLocally ? 'PASSED' : failure()
    await finish(
      input,
      inputState,
      rejectedLocally ? 'LOCAL_INPUT_REJECTED' : this.failureReason(inputState)
    )
    if (!rejectedLocally) throw new SuiteStopped(inputState)
  }

  private failureReason(
    state: TerminalState,
    turn?: NativeDiagnosticTurnResult
  ): NativeDiagnosticCaseOutcome['reason'] {
    return state === 'EXPIRED'
      ? 'EXPIRED'
      : state === 'CANCELLED'
        ? turn?.status === 'interrupted'
          ? 'NATIVE_INTERRUPTED'
          : 'CANCELLED'
        : state === 'FAILED'
          ? 'NATIVE_FAILED'
          : 'ORIGINAL_OUTCOME_UNKNOWN'
  }
  private outcome(
    original: NativeDiagnosticCaseOutcome,
    state: TerminalState,
    reason: NativeDiagnosticCaseOutcome['reason'],
    entry: NativeDiagnosticCaseEntry | null,
    turn?: NativeDiagnosticTurnResult
  ): NativeDiagnosticCaseOutcome {
    return {
      ...original,
      state,
      reason,
      completedAt: new Date().toISOString(),
      nativeTurnId: entry?.nativeTurnId ?? null,
      holdId: entry?.hold?.id ?? null,
      logicalRequestId: entry?.hold?.logicalRequestId ?? null,
      confirmationId: entry?.receipt?.id ?? null,
      outputSha256: turn ? createHash('sha256').update(turn.text).digest('hex') : null,
      textDeltaCount: turn?.textDeltaCount ?? null
    }
  }
}
