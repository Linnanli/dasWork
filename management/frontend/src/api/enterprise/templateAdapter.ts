/** Adapts enterprise contracts to the original template page and form types. */
import type { DeptForm, DeptQuery, DeptTreeVO, DeptVO } from '@/api/system/dept/types';
import type { PostVO } from '@/api/system/post/types';
import type { RoleVO } from '@/api/system/role/types';
import type { UserForm, UserInfoVO, UserProfileForm, UserQuery, UserVO } from '@/api/system/user/types';
import type { R } from '@/api/types';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { handleTree } from '@/utils/ruoyi';
import * as api from './index';

export const isEnterprise = () => useEnterpriseStore.getState().deploymentMode === 'ENTERPRISE';
export const response = <T>(data: T): R<T> => ({ code: 200, msg: '操作成功', data });
export function personToUser(person: api.Person): UserVO {
  return { ...person, userId: person.id, userName: person.login, nickName: person.name, deptId: person.departmentId || undefined,
    deptName: person.departmentName, status: person.state === 'DISABLED' ? '1' : '0', accountStatus: person.state,
    createTime: person.createdAt, updateTime: person.updatedAt, roles: [{ roleId: person.role, roleName: roleNames[person.role], roleKey: person.role } as RoleVO] };
}
export const roleNames = { ENTERPRISE_ADMIN: '企业管理员', DEPARTMENT_ADMIN: '部门管理员', EMPLOYEE: '普通员工' };
export function departmentToDept(department: api.Department): DeptVO {
  return { ...department, deptId: department.id, deptCode: department.code, deptName: department.name,
    parentId: department.parentId || 0, status: department.status === 'ACTIVE' ? '0' : '1', createTime: department.createdAt };
}
export async function departments(query?: DeptQuery) {
  const { items } = await api.listDepartments();
  return response(items.map(departmentToDept).filter(row => (!query?.deptName || row.deptName.includes(query.deptName))
    && (!query?.deptCategory || row.deptCategory?.includes(query.deptCategory)) && (!query?.status || row.status === query.status)));
}
export async function departmentTree() {
  const result = await departments();
  const rows: DeptTreeVO[] = result.data.map(row => ({ id: row.deptId, parentId: row.parentId || 0, label: row.deptName, weight: row.orderNum || 0, disabled: row.status === '1' }));
  return response(handleTree(rows, 'id'));
}
export async function people(query: UserQuery) {
  const result = await api.listPeople({ departmentId: query.deptId, includeChildren: query.includeChildren ?? true,
    login: query.userName, name: query.nickName, phoneNumber: query.phoneNumber, search: query.search,
    state: query.accountStatus || (query.status === '1' ? 'DISABLED' : query.status === '0' ? 'ENABLED' : undefined), role: query.role,
    beginTime: query.params?.beginTime, endTime: query.params?.endTime, page: query.pageNum || 1, pageSize: query.pageSize || 20 });
  const rows = result.items.map(personToUser).filter(row => query.status !== '0' || row.status === '0');
  return response({ rows, total: result.total });
}
export async function posts(deptId?: string | number, postIds: Array<string | number> = []) {
  return response((await api.postOptions(deptId, postIds)).items);
}
export async function userInfo(id?: string | number, self = false): Promise<R<UserInfoVO>> {
  const person = id ? await (self ? api.getProfile() : api.getPerson(String(id))) : undefined;
  const postRes = await posts(person?.departmentId || undefined, person?.postIds);
  const roles = Object.entries(roleNames).map(([roleId, roleName]) => ({ roleId, roleName, roleKey: roleId, status: '0' } as RoleVO));
  return response({ user: person ? personToUser(person) : undefined, posts: postRes.data, postIds: person?.postIds || [], roles,
    roleIds: person ? [person.role] : [], roleGroup: person ? roleNames[person.role] : '', postGroup: person?.posts?.map(post => post.postName).join(', ') || '' });
}
export const personInput = (data: UserForm) => ({ login: data.userName!, name: data.nickName!, departmentId: data.deptId ? String(data.deptId) : undefined,
  jobNumber: data.jobNumber, email: data.email, phoneNumber: data.phoneNumber, gender: data.gender, remark: data.remark,
  postIds: data.postIds, reason: data.reason!, expectedVersion: data.version });
export async function savePerson(data: UserForm, commandId: string) {
  return data.userId ? api.updatePerson(String(data.userId), { ...personInput(data), commandId }) : api.createPerson({ ...personInput(data), departmentId: String(data.deptId), commandId });
}
export const departmentInput = (data: DeptForm) => ({ code: data.deptCode!, name: data.deptName!, parentId: data.parentId ? String(data.parentId) : null,
  deptCategory: data.deptCategory, orderNum: data.orderNum, leader: data.leader, phone: data.phone, email: data.email, status: data.status === '1' ? 'DISABLED' as const : 'ACTIVE' as const, reason: data.reason!, expectedVersion: data.version });
export async function saveDepartment(data: DeptForm, commandId: string) {
  return data.deptId ? api.updateDepartment(String(data.deptId), { ...departmentInput(data), commandId }) : api.createDepartment({ ...departmentInput(data), commandId });
}
export async function updateProfile(data: UserProfileForm) {
  const profile = await api.getProfile();
  const result = await api.updateProfile({ ...data, name: data.nickName || profile.name, expectedVersion: data.version ?? profile.version, commandId: data.commandId || crypto.randomUUID(), reason: '修改个人资料' });
  return response(result);
}
export async function updatePassword(oldPassword: string, password: string, version?: number, commandId = crypto.randomUUID()) {
  const profile = version === undefined ? await api.getProfile() : undefined;
  const result = await api.changeOwnPassword({ oldPassword, password, expectedVersion: version ?? profile!.version, commandId });
  useEnterpriseStore.getState().setSession(result.token, { ...result.user, purpose: result.purpose, expiresAt: result.expiresAt });
  return response({});
}
