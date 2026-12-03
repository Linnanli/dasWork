import type { AccountStatus, EnterpriseIdentity, EnterpriseRole } from '@/stores/enterpriseStore';
import { enterpriseRequest } from './request';
import type { BackendRoute } from '@/api/types';
import type { PostVO } from '@/api/system/post/types';
import type { UserInfo } from '@/api/system/user/types';

export interface SetupStatus { mode: 'TEMPLATE' | 'ENTERPRISE'; state: 'NOT_INITIALIZED' | 'READY' | 'BLOCKED' }
export interface SessionResult { token: string; purpose: EnterpriseIdentity['purpose']; user: Omit<EnterpriseIdentity, 'purpose'>; expiresAt?: string }
export interface Department { id: string; code: string; name: string; parentId: string | null; parentCode: string | null; status: 'ACTIVE' | 'DISABLED'; version: number; isRoot: boolean; deptCategory?: string; orderNum?: number; leader?: string; phone?: string; email?: string; createdAt?: string }
export interface OrganizationWrite { operationId?: string }
export interface ManagementScope { departmentId: string; includeChildren: boolean }
export interface IntegrationState { state: 'NOT_INTEGRATED' }
export interface Person {
  id: string; login: string; name: string; departmentId: string; departmentCode: string; departmentName: string;
  jobNumber?: string; email?: string; role: EnterpriseRole; state: AccountStatus; version: number; updatedAt: string;
  phoneNumber?: string; gender?: string; remark?: string; avatar?: string; avatarUrl?: string; createdAt?: string; loginIp?: string; loginDate?: string; postIds: string[]; posts: PostVO[];
  managementScopes: ManagementScope[]; models: IntegrationState | { state: 'QUERY_AVAILABLE' }; usage: IntegrationState; tasks: IntegrationState;
  lastAvailableEnterpriseAdmin?: boolean;
}
export interface WriteCommand { commandId: string; reason: string; expectedVersion?: number }
export interface DeliveryReference { deliveryId: string; expiresAt: string; kind?: 'INITIAL' | 'RESET'; version?: number }
export interface Delivery { deliveryId: string; state: string; expiresAt: string; kind: 'INITIAL' | 'RESET' }
export interface ClaimedDelivery { deliveryId: string; expiresAt: string; items: Array<{ userId: string; login: string; credential: string; kind: 'INITIAL' | 'RESET' }> }
export interface Page<T> { items: T[]; total: number; page: number; pageSize: number }
export interface Audit { id: string; actorLogin: string; action: string; before: unknown; after: unknown; reason: string; result: string; createdAt: string }
export interface ImportCapacity { configured: boolean; validated: boolean; maxBytes: number; maxRows: number }
export type ImportKind = 'DEPARTMENTS' | 'PEOPLE';
export interface ImportCounts { added: number; updated: number; moved: number; errors: number; pending?: number; failedRestored?: number; reviewRequired?: number }
export interface ImportResult { batchId: string; state: 'COMMITTED'; counts: ImportCounts; rows: Array<{ rowNumber: number; object: string; state: 'SAVED' | 'FAILED' | 'FAILED_RESTORED' | 'PENDING' | 'REVIEW_REQUIRED'; operationId?: string; action?: string; errors: Array<{ code: string; message: string }> }>; items: Array<{ id: string; login?: string; code?: string; deliveryId?: string; expiresAt?: string }> }
export interface ImportProgress extends Omit<ImportResult, 'state'> { state: 'COMMITTING'; processedRows: number; totalRows: number }
export interface ImportPreview {
  batchId: string; kind: ImportKind; mode: 'ADD' | 'UPDATE' | 'UPSERT'; state: string; version: number; counts: ImportCounts;
  rows: Array<{ rowNumber: number; action: string; object: string; state?: 'SAVED' | 'FAILED'; before: unknown; after: unknown; errors: Array<{ code: string; message: string }> }>;
  result?: ImportResult; progress?: ImportProgress; expiresAt?: string;
}

const get = <T>(url: string, params?: object, anonymous = false) => enterpriseRequest<T>({ url: `/enterprise${url}`, method: 'get', params }, anonymous);
const post = <T>(url: string, data: unknown, anonymous = false) => enterpriseRequest<T>({ url: `/enterprise${url}`, method: 'post', data }, anonymous);
const put = <T>(url: string, data: unknown) => enterpriseRequest<T>({ url: `/enterprise${url}`, method: 'put', data });

export const setupStatus = () => get<SetupStatus>('/setup/status', undefined, true);
export const initialize = (data: { enterpriseName: string; login: string; name: string; password: string; confirmPassword: string; commandId: string }) => post<{ state: 'READY' }>('/setup', data, true);
export const enterpriseLogin = (data: { login: string; password: string }) => post<SessionResult>('/auth/login', data, true);
export const enterpriseMe = () => get<EnterpriseIdentity>('/auth/me');
export const enterpriseNavigation = () => get<{ routes: BackendRoute[]; userInfo: UserInfo; modules: { workflow: boolean; ai: boolean; admin: boolean; job: boolean; demo: boolean } }>('/navigation');
export const enterpriseRoles = () => get<{ items: Array<{ id: string; role: EnterpriseRole; name: string; memberCount: number }> }>('/roles');
export const enterpriseLogout = () => post<object>('/auth/logout', {});
export const reportActivity = () => post<object>('/auth/activity', {});
export const changePassword = (data: { password: string; confirmPassword: string; commandId: string }) => post<SessionResult>('/auth/change-password', data);
export const resetLogin = (data: { login: string; code: string }) => post<SessionResult>('/auth/reset-login', data, true);
export const queryCommand = (commandId: string) => get<{ commandId: string; result: unknown }>(`/commands/${encodeURIComponent(commandId)}`);
export const listDepartments = () => get<{ items: Department[] }>('/departments');
export const createDepartment = (data: WriteCommand & { code: string; name: string; parentId?: string | null; deptCategory?: string; orderNum?: number; leader?: string | number; phone?: string; email?: string; status?: Department['status'] }) => post<Department>('/departments', data);
export const updateDepartment = (id: string, data: WriteCommand & { name: string; parentId?: string | null; deptCategory?: string; orderNum?: number; leader?: string | number; phone?: string; email?: string; status?: Department['status'] }) => put<Department & OrganizationWrite>(`/departments/${id}`, data);
export const departmentImpact = (id: string, parentId?: string | null) => get<{ childCount: number; memberCount: number; historyCount: number; version: number; models: IntegrationState; tasks: IntegrationState }>(`/departments/${id}/impact`, { parentId: parentId || '' });
export const changeDepartmentStatus = (id: string, data: WriteCommand & { status: Department['status'] }) => post<Department>(`/departments/${id}/status`, data);
export const deleteDepartment = (id: string, data: WriteCommand) => enterpriseRequest<Department>({ url: `/enterprise/departments/${id}`, method: 'delete', data });
export const listPeople = (params: object) => get<Page<Person>>('/people', params);
export const getPerson = (id: string) => get<Person>(`/people/${id}`);
export const createPerson = (data: WriteCommand & { login: string; name: string; departmentId?: string; jobNumber?: string; email?: string; phoneNumber?: string; gender?: string; remark?: string; postIds?: Array<string | number> }) => post<Person & DeliveryReference>('/people', data);
export const updatePerson = (id: string, data: WriteCommand & { name: string; departmentId?: string; jobNumber?: string; email?: string; phoneNumber?: string; gender?: string; remark?: string; postIds?: Array<string | number> }) => put<Person & OrganizationWrite>(`/people/${id}`, data);
export const personImpact = (id: string, departmentId: string) => get<{ version: number; managementScopesUnchanged: boolean; historyUnchanged: boolean; models: IntegrationState; budget: IntegrationState; tasks: IntegrationState }>(`/people/${id}/impact`, { departmentId });
export const updatePersonRole = (id: string, data: WriteCommand & { role: EnterpriseRole; managementScopes: ManagementScope[] }) => put<Person>(`/people/${id}/role`, data);
export const changePersonStatus = (id: string, data: WriteCommand & { state: 'ACTIVE' | 'DISABLED'; confirmationLogin: string }) => post<Person>(`/people/${id}/status`, data);
export const personHistory = (id: string, params: object) => get<Page<Audit>>(`/people/${id}/history`, params);
export const issueCredential = (id: string, data: WriteCommand & { kind: 'INITIAL' | 'RESET' }) => post<DeliveryReference>(`/people/${id}/credentials`, data);
export const claimDelivery = (id: string) => post<ClaimedDelivery>(`/deliveries/${encodeURIComponent(id)}/claim`, {});
export const getDelivery = (id: string) => get<Delivery>(`/deliveries/${encodeURIComponent(id)}`);
export const importCapacity = () => get<ImportCapacity>('/imports/capacity');
export const importTemplate = (kind: ImportKind) => enterpriseRequest<Blob>({ url: '/enterprise/imports/template', method: 'get', params: { kind }, responseType: 'blob' });
export const previewImport = (file: File, kind: ImportKind, mode: 'ADD' | 'UPDATE' | 'UPSERT') => {
  const data = new FormData(); data.append('file', file); data.append('kind', kind); data.append('mode', mode);
  return post<ImportPreview>('/imports/preview', data);
};
export const getImport = (id: string) => get<ImportPreview>(`/imports/${encodeURIComponent(id)}`);
export const commitImport = (id: string, data: WriteCommand) => post<ImportResult>(`/imports/${encodeURIComponent(id)}/commit`, data);
export const importErrors = (id: string) => enterpriseRequest<Blob>({ url: `/enterprise/imports/${encodeURIComponent(id)}/errors`, method: 'get', responseType: 'blob' });

export const postOptions = (departmentId?: string | number, postIds: Array<string | number> = []) => get<{ items: PostVO[] }>('/post-options', { departmentId, postIds: postIds.join(',') });
export const getProfile = () => get<Person>('/profile');
export const updateProfile = (data: WriteCommand & { name: string; phoneNumber?: string; email?: string; gender?: string; avatar?: string | number }) => put<Person>('/profile', data);
export const changeOwnPassword = (data: { oldPassword: string; password: string; expectedVersion: number; commandId: string }) => post<SessionResult>('/auth/own-password', data);
export const deletePerson = (id: string, data: WriteCommand & { confirmationLogin: string }) => enterpriseRequest<{ deleted: true }>({ url: `/enterprise/people/${id}`, method: 'delete', data });
export const deletePeople = (data: WriteCommand & { items: Array<{ id: string; expectedVersion: number; confirmationLogin: string }> }) => post<{ deleted: true; count: number; ids: string[] }>('/people/delete', data);
export const unlockPerson = (id: string, data: WriteCommand) => post<object>(`/people/${id}/unlock`, data);
export const exportPeople = (params: object) => enterpriseRequest<Blob>({ url: '/enterprise/people/export', method: 'get', params, responseType: 'blob' });

export const uploadAvatar = (data: FormData) => post<{ url: string; fileName: string; ossId: string }>('/profile/avatar', data);
