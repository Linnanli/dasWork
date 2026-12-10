import { create } from 'zustand';
import type { BackendRoute, RuntimeMenuItem } from '@/api/types';
import { getInfo } from '@/api/login';
import { getRouters } from '@/api/menu';
import { backendRoutesToMenu } from '@/utils/menu';
import { useUserStore } from './userStore';
import { useEnterpriseStore } from './enterpriseStore';
import { enterpriseNavigation } from '@/api/enterprise';
import { enterpriseMenuRoutes } from '@/utils/enterpriseMenus';

interface PermissionState {
  backendRoutes: BackendRoute[];
  menuData: RuntimeMenuItem[];
  reloadMenus: () => Promise<void>;
  clearMenus: () => void;
}

export const usePermissionStore = create<PermissionState>(set => ({
  backendRoutes: [],
  menuData: [],
  reloadMenus: async () => {
    if (useEnterpriseStore.getState().deploymentMode === 'ENTERPRISE') {
      const generation = useEnterpriseStore.getState().generation;
      const result = await enterpriseNavigation();
      if (generation !== useEnterpriseStore.getState().generation) return;
      const backendRoutes = enterpriseMenuRoutes(result.routes, result.userInfo.roles.includes('ENTERPRISE_ADMIN'));
      useUserStore.getState().setUserInfo(result.userInfo);
      useEnterpriseStore.getState().setModules(result.modules);
      set({ backendRoutes, menuData: backendRoutesToMenu(backendRoutes) });
      return;
    }
    const [infoRes, routerRes] = await Promise.all([getInfo(), getRouters()]);
    const backendRoutes = routerRes.data || [];
    useUserStore.getState().setUserInfo(infoRes.data);
    set({
      backendRoutes,
      menuData: backendRoutesToMenu(backendRoutes)
    });
  },
  clearMenus: () => {
    set({ backendRoutes: [], menuData: [] });
  }
}));
