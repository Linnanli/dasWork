import { isEnterprise, departments } from '@/api/enterprise/templateAdapter';
import type { R } from '@/api/types';
import request from '@/api/request';
import type { DeptForm, DeptQuery, DeptVO } from './types';

export function listDept(query?: DeptQuery) {
  if (isEnterprise()) return departments(query);
  return request<R<DeptVO[]>>({
    url: '/system/dept/list',
    method: 'get',
    params: query
  });
}

export function optionSelect(deptIds: Array<number | string>) {
  return request<R<DeptVO[]>>({
    url: `/system/dept/optionselect?deptIds=${deptIds}`,
    method: 'get'
  });
}

export function listDeptExcludeChild(deptId: string | number) {
  if (isEnterprise()) return departments().then(result => {
    const excluded = new Set([String(deptId)]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const row of result.data) if (excluded.has(String(row.parentId)) && !excluded.has(String(row.deptId))) { excluded.add(String(row.deptId)); changed = true; }
    }
    return { ...result, data: result.data.filter(row => !excluded.has(String(row.deptId))) };
  });
  return request<R<DeptVO[]>>({
    url: `/system/dept/list/exclude/${deptId}`,
    method: 'get'
  });
}

export function getDept(deptId: string | number) {
  if (isEnterprise()) return departments().then(result => {
    const data = result.data.find(row => String(row.deptId) === String(deptId));
    if (!data) throw new Error('部门不存在或不在授权范围内');
    return { ...result, data };
  });
  return request<R<DeptVO>>({
    url: `/system/dept/${deptId}`,
    method: 'get'
  });
}

export function addDept(data: DeptForm) {
  return request<R>({
    url: '/system/dept',
    method: 'post',
    data
  });
}

export function updateDept(data: DeptForm) {
  return request<R>({
    url: '/system/dept',
    method: 'put',
    data
  });
}

export function delDept(deptId: number | string) {
  return request<R>({
    url: `/system/dept/${deptId}`,
    method: 'delete'
  });
}
