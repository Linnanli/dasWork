import { history, Outlet, useLocation } from '@umijs/max';
import { Alert, Button, Result, Spin } from 'antd';
import { useEffect, useMemo, useState } from 'react';
import { enterpriseLogout, enterpriseMe, reportActivity } from '@/api/enterprise';
import { errorText, isUnknownResult } from '@/api/enterprise/request';
import type { AdaptedTagViewItem } from '@/components/layout/TagsView';
import BasicLayout, { type BasicLayoutAdapter } from '@/layouts/BasicLayout';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import type { PeopleNavigationState, PeopleReturnPosition } from '@/pages/system/user/navigation';
import { roleLabels } from './common';
import CommandLookup from './CommandLookup';
import { usePermissionStore } from '@/stores/permissionStore';
import { useUserStore } from '@/stores/userStore';
import { flattenBackendRoutes } from '@/utils/menu';
import MessageBox from '@/components/layout/MessageBox';
import { useNoticeStore } from '@/stores/noticeStore';

const enterpriseHome: AdaptedTagViewItem = { key: '/admin/home', path: '/admin/home', fullPath: '/admin/home', title: '首页', icon: 'dashboard', affix: true };
const resolveEnterpriseMeta: BasicLayoutAdapter['resolveRouteMeta'] = pathname => {
  if (pathname === '/admin/home') return { title: '首页', icon: 'dashboard', affix: true };
  if (/^\/system\/user\/[^/]+$/.test(pathname)) return { title: '用户详情', icon: 'user' };
  return undefined;
};

function safePeopleNavigation(state: unknown, userId: string, generation: number): PeopleNavigationState | undefined {
  if (!state || typeof state !== 'object' || !('peopleReturnPosition' in state)) return undefined;
  const raw = state.peopleReturnPosition;
  if (!raw || typeof raw !== 'object') return undefined;
  const value = raw as Partial<PeopleReturnPosition> & { tableScrollTop?: number; tableScrollLeft?: number };
  if (value.userId !== userId || value.generation !== generation || typeof value.search !== 'string' || value.search.length > 4096
    || typeof value.personId !== 'string' || !value.personId || value.personId.length > 128
    || typeof value.scrollX !== 'number' || !Number.isFinite(value.scrollX) || value.scrollX < 0
    || typeof value.scrollY !== 'number' || !Number.isFinite(value.scrollY) || value.scrollY < 0) return undefined;
  const position: PeopleReturnPosition & { tableScrollTop?: number; tableScrollLeft?: number } = {
    search: value.search, userId, generation, personId: value.personId, scrollX: value.scrollX, scrollY: value.scrollY
  };
  for (const key of ['tableScrollTop', 'tableScrollLeft'] as const) {
    const number = value[key];
    if (typeof number === 'number' && Number.isSafeInteger(number) && number >= 0) position[key] = number;
  }
  return { peopleReturnPosition: position };
}

export default function EnterpriseLayout() {
  const { pathname } = useLocation();
  const token = useEnterpriseStore(state => state.token);
  const identity = useEnterpriseStore(state => state.identity);
  const generation = useEnterpriseStore(state => state.generation);
  const enterpriseRoutes = usePermissionStore(state => state.backendRoutes);
  const [loading, setLoading] = useState(true);
  const [verifiedGeneration, setVerifiedGeneration] = useState<number>();
  const [error, setError] = useState<{ message: string; blocking: boolean }>();
  useEffect(() => {
    if (!token) { history.replace('/admin/login'); return; }
    let alive = true;
    let verified = false;
    const load = async () => {
      try {
        const user = await enterpriseMe();
        if (!alive || useEnterpriseStore.getState().token !== token || useEnterpriseStore.getState().generation !== generation) return;
        useEnterpriseStore.getState().setIdentity(user);
        if (user.purpose === 'NORMAL' && user.role !== 'EMPLOYEE') await usePermissionStore.getState().reloadMenus();
        if (!alive || useEnterpriseStore.getState().generation !== generation) return;
        verified = true;
        setError(undefined);
        if (user.purpose === 'PASSWORD_CHANGE') history.replace('/admin/change-password');
      } catch (failure) {
        if (alive && useEnterpriseStore.getState().generation === generation) {
          // A transient observation failure must retain pending commands; authorization failures still close the view.
          if (!isUnknownResult(failure)) verified = false;
          setError({ message: errorText(failure), blocking: !verified || !isUnknownResult(failure) });
        }
      }
      finally { if (alive && useEnterpriseStore.getState().generation === generation) { setVerifiedGeneration(generation); setLoading(false); } }
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 60000);
    const visible = () => { if (!document.hidden) void load(); };
    document.addEventListener('visibilitychange', visible);
    return () => { alive = false; clearInterval(timer); document.removeEventListener('visibilitychange', visible); };
  }, [token, generation]);
  useEffect(() => {
    let last = 0;
    const activity = (event: Event) => {
      if (!event.isTrusted || !token || identity?.purpose !== 'NORMAL' || Date.now() - last < 30000) return;
      last = Date.now(); void reportActivity().catch(() => undefined);
    };
    window.addEventListener('pointerdown', activity); window.addEventListener('keydown', activity);
    return () => { window.removeEventListener('pointerdown', activity); window.removeEventListener('keydown', activity); };
  }, [identity?.purpose, token]);
  useEffect(() => {
    if (verifiedGeneration !== generation || identity?.purpose !== 'NORMAL' || identity.role !== 'ENTERPRISE_ADMIN') return;
    let alive = true;
    const start = async () => {
      const push = await import('@/utils/push');
      if (!alive) return;
      await push.initMessageBox();
      if (alive) push.initPush();
    };
    void start().catch(() => undefined);
    return () => { alive = false; void import('@/utils/push').then(push => push.closePush()); useNoticeStore.getState().clearNotice(); };
  }, [verifiedGeneration, generation, identity?.purpose, identity?.role]);
  const adapter = useMemo<BasicLayoutAdapter | undefined>(() => {
    if (!identity) return undefined;
    return {
      sessionKey: `${identity.id}:${generation}:${identity.role}:${identity.version ?? 0}:${identity.purpose}:${identity.state}`,
      identity: { title: `${identity.name} · ${roleLabels[identity.role]}` },
      routes: enterpriseRoutes, home: enterpriseHome,
      statusBanner: error && !error.blocking ? <Alert type="warning" showIcon title="暂时无法核对账号信息" description={error.message} /> : undefined,
      profile: { path: '/user/profile', title: '个人中心' },
      onLogout: async () => { try { await enterpriseLogout(); } finally { useEnterpriseStore.getState().clearSession(); usePermissionStore.getState().clearMenus(); useUserStore.getState().clearUserInfo(); history.replace('/admin/login'); } },
      extraActions: identity.role === 'ENTERPRISE_ADMIN' ? [<MessageBox key="message" userId={identity.id} />, <CommandLookup key="commandLookup" />] : [],
      activeMenuPath: pathname => pathname.startsWith('/system/user/') ? '/system/user' : pathname,
      resolveRouteMeta: (pathname, search) => resolveEnterpriseMeta(pathname, search) ?? flattenBackendRoutes(enterpriseRoutes).find(route => route.fullPath === pathname)?.meta,
      navigationState: (targetPath, storedState, currentState) => {
        const current = safePeopleNavigation(currentState, identity.id, generation);
        const saved = safePeopleNavigation(storedState, identity.id, generation);
        const separator = targetPath.indexOf('?');
        const pathname = separator < 0 ? targetPath : targetPath.slice(0, separator);
        const search = separator < 0 ? '' : targetPath.slice(separator);
        if (pathname === '/system/user' && current?.peopleReturnPosition?.search === search) return current;
        return saved ?? current;
      }
    };
  }, [identity, generation, enterpriseRoutes, error]);
  if (!token || loading || verifiedGeneration !== generation || identity?.purpose === 'PASSWORD_CHANGE') return <div className="enterprise-loading"><Spin /></div>;
  if (error?.blocking) return <Result status="error" title="读取账号信息失败" subTitle={error.message} extra={<Button onClick={() => window.location.reload()}>重新读取</Button>} />;
  if (identity?.role === 'EMPLOYEE' && identity.state === 'ACTIVE' && identity.purpose === 'NORMAL' && pathname === '/admin/skills-hub') {
    return <main key={adapter?.sessionKey} style={{ maxWidth: 1300, margin: '0 auto', padding: 24 }}>
      <div style={{ textAlign: 'right', marginBottom: 12 }}>{identity.name} <Button type="link" onClick={() => void adapter?.onLogout()}>退出</Button></div>
      <Outlet />
    </main>;
  }
  if (identity?.role === 'EMPLOYEE') return <Result status="403" title="请使用客户端" subTitle="普通员工不能进入管理数据。" extra={<Button onClick={() => void adapter?.onLogout()}>退出</Button>} />;
  if (!identity || !adapter) return null;
  if (identity.state !== 'ACTIVE') return <Result status="403" title="当前账号不能访问管理系统" extra={<Button onClick={() => void adapter.onLogout()}>退出</Button>} />;
  return <BasicLayout key={adapter.sessionKey} adapter={adapter} />;
}
