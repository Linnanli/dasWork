import type { BackendRoute } from '@/api/types';

export const enterpriseHomeRoute: BackendRoute = { path: '/admin/home', name: 'EnterpriseHome', meta: { title: '首页', icon: 'dashboard' } };

/** Keep original template URLs: existing page links, query parameters and route params continue to work. */
export function enterpriseMenuRoutes(routes: BackendRoute[], enterpriseAdmin = false): BackendRoute[] {
  const clean = (items: BackendRoute[]): BackendRoute[] => items
    .filter(route => !['system/user/authRole', 'system/role/authUser'].includes(route.component || ''))
    .map(route => ({ ...route, children: route.children ? clean(route.children) : undefined }));
  return [enterpriseHomeRoute, { path: '/admin/budgets', name: 'EnterpriseBudgets', meta: { title: '当前预算', icon: 'wallet' } }, { path: '/admin/native-logs', name: 'EnterpriseNativeLogs', meta: { title: '历史日志', icon: 'search' } }, ...(enterpriseAdmin ? [{ path: '/admin/models', name: 'EnterpriseAiModels', meta: { title: '模型与凭证', icon: 'robot' } }, { path: '/admin/mcp', name: 'EnterpriseMcp', meta: { title: 'MCP 连接器', icon: 'link' } }, { path: '/admin/native-subjects', name: 'EnterpriseNativeSubjects', meta: { title: '原生主体初始化', icon: 'tree' } }, { path: '/admin/traces', name: 'EnterpriseTaskTraces', meta: { title: '任务追踪与凭据', icon: 'search' } }] : []), ...clean(routes)];
}
