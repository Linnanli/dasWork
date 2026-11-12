export interface NativeLogQuery {
  startDate: string;
  endDate: string;
  employeeId?: string | null;
  departmentId?: string | null;
  modelId?: string | null;
  status?: 'success' | 'failure' | null;
  requestId?: string | null;
  page: number;
  pageSize: number;
}
export interface NativeLogRow {
  nativeRequestId: string;
  nativeCallId: string | null;
  model: string | null;
  status: 'success' | 'failure' | 'UNRECOGNIZED';
  errorCategory: 'RATE_LIMIT' | 'UPSTREAM_CLIENT_ERROR' | 'UPSTREAM_SERVER_ERROR' | 'UNRECOGNIZED' | null;
  startedAt: string;
  endedAt: string | null;
  durationMs: string | null;
  inputTokens: string | null;
  outputTokens: string | null;
  totalTokens: string | null;
  rawAmount: string | null;
  currencyEvidence: 'UNVERIFIED';
  ttftState: 'STREAMING_MODE_UNVERIFIED';
  deploymentId: string | null;
}
export interface LogMetrics {
  logRows: string;
  successfulRows: string;
  failedRows: string;
  unrecognizedRows: string;
  inputTokens: string | null;
  outputTokens: string | null;
  totalTokens: string | null;
  rawAmount: string | null;
}
export interface LogDay { shanghaiDate: string; metrics: LogMetrics }
export interface DeploymentGroup { deploymentId: string; totals: LogMetrics; days: LogDay[] }
export interface DeploymentReference {
  state: 'OBSERVED' | 'UNAVAILABLE';
  dateBasis: 'LOG_START_TIME_ASIA_SHANGHAI';
  unassignedRows: string | null;
  groups: DeploymentGroup[];
  reasonCode: 'NATIVE_LOG_DEPLOYMENT_CAPACITY' | 'NATIVE_LOG_DEPLOYMENT_UNVERIFIED' | null;
}
export interface NativeLogView {
  contractVersion: 'LITELLM_NATIVE_LOGS_V1';
  query: NativeLogQuery;
  rows: NativeLogRow[];
  total: number;
  totalPages: number;
  source: 'LITELLM_SPEND_LOGS_V2';
  timezone: 'Asia/Shanghai';
  completeness: 'UNCONFIRMED';
  currencyEvidence: 'UNVERIFIED';
  observedAt: string;
  reasonCodes: string[];
  deployments: DeploymentReference;
  organizationDays: LogDay[] | null;
}
