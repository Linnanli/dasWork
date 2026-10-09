import type { BackendRoute } from '@/api/types';

export const enterpriseHomeRoute: BackendRoute = { path: '/admin/home', name: 'EnterpriseHome', meta: { title: '首页', icon: 'dashboard' } };

/** Keep original template URLs: existing page links, query parameters and route params continue to work. */
export function enterpriseMenuRoutes(routes: BackendRoute[]): BackendRoute[] {
  const clean = (items: BackendRoute[]): BackendRoute[] => items
    .filter(route => !['system/user/authRole', 'system/role/authUser'].includes(route.component || ''))
    .map(route => ({ ...route, children: route.children ? clean(route.children) : undefined }));
  return [enterpriseHomeRoute, ...clean(routes)];
}
