import { enterpriseRequest } from './request';

export type Kind = 'SKILL' | 'PLUGIN';
export interface Evidence {
  submissionId: string;
  revision: number;
  scanId: string;
  digest: string;
  mode: string;
  completed: string;
}
export interface Version { id: string; version: string; description?: string; published_at?: string }
export interface Plugin {
  skills: string[];
  mcp: boolean;
  hooks: boolean;
  sha256: string;
}
export type ReceiptStatus = 'UNCONFIRMED' | 'WAITING' | 'DISABLED' | 'NOT_INSTALLED' | 'FAILED' | 'UNSUPPORTED';
export interface Receipt { session: string; employee: string; status: ReceiptStatus; updatedAt: string; reasonCode?: string }
export interface RevocationResult extends Page<Receipt> {
  operationId: string;
  itemId: string;
  revocationRevision: string;
  startedAt: string;
  counts: Partial<Record<ReceiptStatus, number>>;
}
export interface Revocation { operationId: string; revocationRevision: string; receiptsAvailable: boolean }
export interface Entry {
  id?: string;
  canRevoke?: boolean;
  forceDisabled?: boolean;
  lastRevocationId?: string;
  name: string;
  type: Kind;
  version?: string;
  description?: string;
  tags: string[];
  created_by?: string;
  updated_at?: string;
  download_count?: number;
  plugin?: Plugin;
  versions?: Version[];
  nextOffset?: number;
}
export interface Submission {
  id: string;
  skill_name: string;
  proposal: Entry;
  current?: Entry;
  plugin?: Plugin;
  created_at: string;
  revision: number;
  submitted_by: string;
  status: 'pending_review' | 'approved' | 'withdrawn' | 'rejected';
  operation: 'create' | 'update';
  can_edit: boolean;
  rejection_reason?: string;
}
export interface ScanResult {
  configured: boolean;
  passed: boolean;
  scan?: {
    id: string;
    status: 'running' | 'failed' | 'completed';
    started_at: string;
    archive_sha256: string;
    error?: string;
    report?: {
      risk_score: number;
      complete: boolean;
      scan_mode: string;
      scanner_version: string;
      limitations: string[];
      findings: {
        rule_id: string;
        severity: string;
        message: string;
        file: string;
        start_line?: number;
        remediation?: string;
      }[];
    };
  };
}
export interface Page<T> { items: T[]; total: number; more: boolean }
export interface Filters { query: string; tag: string; sort: string; order: string; page: number; size: number }

const root = '/enterprise/skills-hub';
const item = (id: string) => root + '/submissions/' + encodeURIComponent(id);
const market = (name: string) => root + '/market/' + encodeURIComponent(name);
const lifecycle = (name: string) => root + '/lifecycle/' + encodeURIComponent(name);
function update<T = void>(url: string, data: unknown, method = 'POST') {
  return enterpriseRequest<T>({ url, method, data });
}

export const hub = {
  market: (type: Kind, filters: Filters) => enterpriseRequest<Page<Entry>>({ url: root + '/market', params: { type, ...filters } }),
  detail: (name: string, offset = 0) => enterpriseRequest<Entry>({ url: market(name), params: { offset } }),
  unlisted: (page: number) => enterpriseRequest<Page<Entry>>({ url: root + '/unlisted', params: { page } }),
  evidence: (name: string, versionId?: string) =>
    enterpriseRequest<Evidence>({ url: lifecycle(name) + '/evidence', params: { versionId } }),
  revoke: (entry: Entry, operationId: string, reason: string) => update<Revocation>(root + '/revocations', {
    operationId, itemId: entry.id, name: entry.name, expectedUpdatedAt: entry.updated_at, reason: reason.trim()
  }),
  results: (operationId: string, page: number) => enterpriseRequest<RevocationResult>({
    url: root + '/revocations/' + encodeURIComponent(operationId), params: { page, size: 20 }
  }),
  unlist: (entry: Entry) => update(lifecycle(entry.name) + '/UNLIST', { updated: entry.updated_at }),
  republish: (entry: Entry, proof: Evidence, versionId?: string) =>
    update(lifecycle(entry.name) + (versionId ? '/RESTORE' : '/RELIST'), {
      updated: entry.updated_at, versionId, submissionId: proof.submissionId, revision: proof.revision,
      scanId: proof.scanId, digest: proof.digest
    }),
  submissions: (page: number) => enterpriseRequest<Page<Submission>>({ url: root + '/submissions', params: { page } }),
  submission: (id: string) => enterpriseRequest<Submission>({ url: item(id) }),
  upload: (data: FormData) => update<{ id: string }>(root + '/upload', data),
  revise: ({ id, revision }: Submission, description: string) => update(item(id), { revision, description }, 'PUT'),
  withdraw: ({ id, revision }: Submission) => update(item(id) + '/withdraw', { revision }),
  reject: ({ id, revision }: Submission, reason: string) => update(item(id) + '/reject', { revision, reason }),
  scan: (id: string) => enterpriseRequest<ScanResult>({ url: item(id) + '/scan' }),
  start: ({ id, revision }: Submission) => update<ScanResult>(item(id) + '/scan', { revision }),
  approve: ({ id, revision }: Submission, scan: NonNullable<ScanResult['scan']>) =>
    update(item(id) + '/approve', { revision, scanId: scan.id, digest: scan.archive_sha256 }),
  download: async ({ name, version }: Entry) => {
    const zip = await enterpriseRequest<Blob>({ url: market(name) + '/download', params: { version }, responseType: 'blob' });
    if (!zip.type.startsWith('application/zip')) throw new Error('下载结果无效，请重新获取当前版本');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(zip);
    link.download = name + '-' + version + '.zip';
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
};
