export type BudgetSubjectType = 'ENTERPRISE' | 'DEPARTMENT' | 'USER';
export interface BudgetScope { subjectType: BudgetSubjectType; subjectId: string }
export interface BudgetGap { field: string; reason: string }
export interface BudgetLayer {
  subjectType: BudgetSubjectType;
  subjectId: string | null;
  name: string;
  relation: string;
  visibility: string;
  bindingStatus: string;
  organizationVersion: string;
  limitMode: string;
  maxBudget: string | null;
  currency: string | null;
  nativeSpend: string | null;
  spendSource: string;
  spendObservedAt: string | null;
  spendVisibility: string;
  nativeValues: {
    maxBudget: string | null; spend: string | null; currency: string | null;
    currencyEvidence: string; spendStatus: string;
  } | null;
  budgetDuration: string | null;
  budgetResetAt: string | null;
  cycle: { timezone: string; start: string | null; end: string | null; readiness: string };
  sync: { writeState: string; cacheState: string; operationId: string | null; observedAt: string | null; reasonCodes: string[] };
  reservationAmount: string | null;
  reservationStatus: string;
  availableAmount: string | null;
  source: string;
  evidenceStatus: string;
  asOf: string;
  watermark: string | null;
  stale: boolean;
  missingFields: BudgetGap[];
  reasonCodes: string[];
}
export interface CurrentBudgetView {
  contractVersion: 'LITELLM_NATIVE_V1';
  cycleMode: 'CURRENT';
  snapshotId: string;
  scope: BudgetScope & { organizationVersion: string };
  timezone: string;
  layers: BudgetLayer[];
  blockingSources: string[];
  blockingSourcesStatus: string;
  reservationAmount: string | null;
  reservationStatus: string;
  availableAmount: string | null;
  source: string;
  evidenceStatus: string;
  asOf: string;
  watermark: string | null;
  stale: boolean;
  missingFields: BudgetGap[];
  reasonCodes: string[];
  coverage: { applicableLayers: number; visibleLayers: number; observedLayers: number; completeness: string };
}

