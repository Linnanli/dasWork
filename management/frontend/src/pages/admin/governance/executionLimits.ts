import type { ExecutionLimitsView, Limits } from '@/api/enterprise/governanceTypes';

export const executionLimitKeys: (keyof Limits)[] = [
  'totalToolCalls',
  'concurrentToolCalls',
  'activeSeconds',
  'consecutiveTechnicalFailures',
  'cooldownSeconds',
  'probeConcurrency'
];
const reference = (value: unknown): value is string =>
  typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const digest = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
/** Expired, incomplete or malformed range metadata must never keep constraining a new edit as if current. */
export function availableExecutionLimits(view: ExecutionLimitsView | undefined, now: number) {
  if (
    !view ||
    view.state !== 'AVAILABLE' ||
    !view.revision ||
    !/^[1-9][0-9]{0,18}$/.test(view.revision) ||
    !view.digest ||
    !/^[a-f0-9]{64}$/.test(view.digest) ||
    !view.validUntil ||
    !Number.isFinite(now) ||
    !Number.isFinite(Date.parse(view.validUntil)) ||
    Date.parse(view.validUntil) <= now ||
    !view.measurement ||
    !reference(view.measurement.evidenceRef) ||
    !digest(view.measurement.evidenceSha256) ||
    !reference(view.measurement.environmentRef) ||
    !reference(view.measurement.workloadRef) ||
    typeof view.measurement.measuredAt !== 'string' ||
    !Number.isFinite(Date.parse(view.measurement.measuredAt)) ||
    Date.parse(view.measurement.measuredAt) > now ||
    !Array.isArray(view.actions) ||
    !view.actions.length ||
    view.actions.some(action => typeof action !== 'string') ||
    new Set(view.actions).size !== view.actions.length ||
    !view.ranges ||
    Object.keys(view.ranges).length !== executionLimitKeys.length ||
    !Array.isArray(view.blockedReasons) ||
    view.blockedReasons.length
  )
    return undefined;
  for (const key of executionLimitKeys) {
    const range = view.ranges[key];
    if (
      !range ||
      !Number.isSafeInteger(range.min) ||
      !Number.isSafeInteger(range.max) ||
      range.min < 1 ||
      range.max < range.min
    )
      return undefined;
  }
  return view;
}
