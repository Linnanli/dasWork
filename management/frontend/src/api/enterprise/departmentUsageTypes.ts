import type { UsageCounters, UsageRange } from './usageTypes.js';

export interface DepartmentUsageCounters extends UsageCounters {
  cacheReadInputTokens: string;
  cacheCreationInputTokens: string;
}
export interface DepartmentUsage {
  contractVersion: 'LITELLM_NATIVE_DEPARTMENT_USAGE_V1';
  snapshotId: string;
  scope: { departmentId: string; organizationVersion: string };
  range: UsageRange;
  state: 'OBSERVED' | 'UNKNOWN' | 'UNSUPPORTED';
  nativeReference: {
    totals: DepartmentUsageCounters;
    days: { nativeDate: string; counters: DepartmentUsageCounters }[];
    pages: number;
    observedAt: string;
  } | null;
  source: 'LITELLM_TAG_DAILY_ACTIVITY';
  dayBoundary: 'UNVERIFIED';
  currencyEvidence: 'UNVERIFIED';
  usagePresence: 'UNVERIFIED';
  completeness: 'UNCONFIRMED';
  paginationConsistency: 'UNCONFIRMED';
  historicalScope: 'ENTERPRISE_WIDE' | 'UNSUPPORTED';
  diagnosticIsolation: 'UNVERIFIED' | 'SEPARATE_ORGANIZATION_MAPPING';
  asOf: string;
  reasonCodes: string[];
}
