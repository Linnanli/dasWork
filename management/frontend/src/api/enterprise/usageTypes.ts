export interface UsageCounters {
  nativeCalls: string;
  successfulCalls: string;
  failedCalls: string;
  inputTokens: string;
  outputTokens: string;
  totalTokens: string;
  rawSpend: string;
}
export interface UsageTiming {
  state: 'OBSERVED' | 'NO_SAMPLES' | 'UNKNOWN';
  sampleScope: 'SUCCESSFUL_NON_INTERNAL_RECORDED_CALLS';
  totalResponseTimeMs: string | null;
  timedRequests: string | null;
  meanResponseTimeMs: string | null;
  reasonCode: 'NO_TIMED_SAMPLES' | 'NATIVE_TIMING_UNAVAILABLE' | 'NATIVE_TIMING_TOTAL_DAY_CONFLICT' | 'NATIVE_SOURCE_UNAVAILABLE' | null;
}
export interface UsageCacheTokens {
  state: 'OBSERVED' | 'UNKNOWN';
  readInputTokens: string | null;
  creationInputTokens: string | null;
  reasonCode: 'NATIVE_CACHE_TOKENS_UNAVAILABLE' | null;
}
export interface UsageDay { nativeDate: string; counters: UsageCounters; timing: UsageTiming; cacheTokens: UsageCacheTokens }
export interface UsageGroup { value: string; totals: UsageCounters; cacheTokens: UsageCacheTokens; days: UsageDay[] }
export interface UsageGrouping {
  dimension: 'MODEL' | 'MODEL_GROUP' | 'PROVIDER';
  state: 'OBSERVED' | 'UNKNOWN';
  groups: UsageGroup[];
  reasonCode: 'NATIVE_GROUPING_UNAVAILABLE' | null;
}
export interface UsageOverview {
  contractVersion: 'LITELLM_NATIVE_V1';
  snapshotId: string;
  scope: { subjectType: 'ENTERPRISE'; subjectId: '1'; organizationVersion: string };
  range: UsageRange;
  timezone: 'Asia/Shanghai';
  logicalUsageState: 'NOT_INTEGRATED';
  nativeCnyCost: string | null;
  shanghaiTrendState: 'UNAVAILABLE';
  nativeReference: {
    state: 'OBSERVED' | 'UNKNOWN';
    dayBoundary: 'UNVERIFIED';
    currencyEvidence: 'CNY' | 'UNVERIFIED';
    usagePresence: 'UNVERIFIED';
    callKindCoverage: 'ALL_NATIVE_RECORDED_KINDS';
    totals: UsageCounters | null;
    days: UsageDay[];
    timing: UsageTiming;
    cacheTokens: UsageCacheTokens;
    groupings: UsageGrouping[];
    observedAt: string | null;
  };
  source: 'LITELLM_ORGANIZATION_DAILY_AGGREGATED';
  evidenceStatus: 'PARTIAL' | 'UNKNOWN';
  asOf: string;
  watermark: null;
  stale: boolean;
  coverage: { completeness: 'UNCONFIRMED'; historicalDepartmentScope: 'NOT_SUPPORTED'; diagnosticIsolation: 'UNVERIFIED' | 'SEPARATE_ORGANIZATION_FILTERED'; observedDays: number };
  missingFields: { field: string; reason: string }[];
  reasonCodes: string[];
  exportSnapshot: {
    state: 'AVAILABLE' | 'UNAVAILABLE';
    expiresAt: string | null;
    stamp: { hash: string; keyId: string; algorithm: 'HMAC_SHA256'; canonicalVersion: 'COMMAND_JSON_V1' } | null;
    reasonCode: string | null;
  };
}
export interface UsageRange { startDate: string; endDate: string }
export interface UsageExport {
  contractVersion: 'LITELLM_NATIVE_V1';
  id: string;
  snapshotId: string;
  state: 'READY';
  rowCount: number;
  filename: string;
  sourceAsOf: string;
  expiresAt: string;
  sha256: string;
}
