import type { CSSProperties, ReactNode } from 'react';
import { EllipsisOutlined, LogoutOutlined, QuestionCircleOutlined, SettingOutlined, UserOutlined } from '@ant-design/icons';
import { ProLayout } from '@ant-design/pro-components';
import { history, Outlet, useLocation } from '@umijs/max';
import { Avatar, Button, ConfigProvider, Dropdown, message, Popover, Space, Spin, Tooltip, theme as antdTheme, type MenuProps } from 'antd';
import enUS from 'antd/locale/en_US';
import zhCN from 'antd/locale/zh_CN';
import 'dayjs/locale/zh-cn';
import dayjs from 'dayjs';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, ViewTransition } from 'react';
import type { BackendRoute, RuntimeMenuItem } from '@/api/types';
import { logout } from '@/api/login';
import { isHandledRequestError } from '@/api/request';
import defaultAvatar from '@/assets/images/profile.jpg';
import appLogo from '@/assets/logo/logo.png';
import KeepAliveTabs from '@/components/layout/KeepAliveTabs';
import LayoutSettings from '@/components/layout/LayoutSettings';
import LocaleSelect from '@/components/layout/LocaleSelect';
import MenuSearch from '@/components/layout/MenuSearch';
import MessageBox from '@/components/layout/MessageBox';
import Screenfull from '@/components/layout/Screenfull';
import SizeSelect from '@/components/layout/SizeSelect';
import TagsView, { type AdaptedTagViewItem, type TagsViewAdapter } from '@/components/layout/TagsView';
import { useAppStore, type LayoutSettingsValue } from '@/stores/appStore';
import { usePermissionStore } from '@/stores/permissionStore';
import { homeTag, useTagsViewStore } from '@/stores/tagsViewStore';
import { useUserStore } from '@/stores/userStore';
import { getToken, removeToken } from '@/utils/auth';
import { appEnv } from '@/utils/env';
import { appendRouteQuery, backendRoutesToMenu, flattenBackendRoutes, routeIcon } from '@/utils/menu';
import { isHttp } from '@/utils/ruoyi';

function menuNode(item: RuntimeMenuItem) {
  return (
    <span className="layout-menu-node">
      {item.icon && <span className="layout-menu-node-icon" aria-hidden="true">{item.icon}</span>}
      <span className="layout-menu-node-title">{item.name}</span>
    </span>
  );
}

export interface BasicLayoutAdapter {
  sessionKey: string;
  identity: { title: string; avatarUrl?: string };
  routes: BackendRoute[];
  home: AdaptedTagViewItem;
  profile: { path: string; title: string };
  onLogout: () => void | Promise<void>;
  extraActions?: ReactNode[];
  statusBanner?: ReactNode;
  title?: string;
  activeMenuPath?: (pathname: string) => string;
  resolveRouteMeta: TagsViewAdapter['resolveRouteMeta'];
  navigationState: TagsViewAdapter['navigationState'];
}

export default function BasicLayout({ adapter }: { adapter?: BasicLayoutAdapter }) {
  const location = useLocation();
  const [loading, setLoading] = useState(!adapter);
  const [refreshKey, setRefreshKey] = useState(0);
  const pushStartedRef = useRef(false);
  const pushRuntimeRef = useRef<typeof import('@/utils/push') | undefined>(undefined);
  const userInfo = useUserStore(state => state.userInfo);
  const clearUserInfo = useUserStore(state => state.clearUserInfo);
  const templateRoutes = usePermissionStore(state => state.backendRoutes);
  const templateMenuData = usePermissionStore(state => state.menuData);
  const backendRoutes = adapter?.routes ?? templateRoutes;
  const menuData = useMemo(() => adapter ? backendRoutesToMenu(adapter.routes) : templateMenuData, [adapter, templateMenuData]);
  const reloadMenus = usePermissionStore(state => state.reloadMenus);
  const clearMenus = usePermissionStore(state => state.clearMenus);
  const resetTags = useTagsViewStore(state => state.resetTags);
  const settingsOpen = useAppStore(state => state.settingsOpen);
  const setSettingsOpen = useAppStore(state => state.setSettingsOpen);
  const storedLayoutSettings = useAppStore(state => state.layoutSettings);
  const layoutSettings = useMemo(() => adapter ? { ...storedLayoutSettings, tagsViewPersist: false } : storedLayoutSettings, [adapter, storedLayoutSettings]);
  const setLayoutSettings = useAppStore(state => state.setLayoutSettings);
  const resetLayoutSettings = useAppStore(state => state.resetLayoutSettings);
  const appLocale = useAppStore(state => state.appLocale);
  const setAppLocale = useAppStore(state => state.setAppLocale);
  const componentSize = useAppStore(state => state.componentSize);
  const setComponentSize = useAppStore(state => state.setComponentSize);
  const [adaptedTags, setAdaptedTags] = useState<AdaptedTagViewItem[]>([adapter?.home ?? homeTag]);
  const [adaptedFullscreen, setAdaptedFullscreen] = useState(false);
  const updateAdaptedTags = useMemo(() => (updater: (tags: AdaptedTagViewItem[]) => AdaptedTagViewItem[]) => setAdaptedTags(updater), []);
  const tagsAdapter: TagsViewAdapter | undefined = adapter ? {
    home: adapter.home, routes: adapter.routes, tags: adaptedTags, setTags: setAdaptedTags, updateTags: updateAdaptedTags,
    fullscreen: adaptedFullscreen, setFullscreen: setAdaptedFullscreen,
    resolveRouteMeta: adapter.resolveRouteMeta, navigationState: adapter.navigationState
  } : undefined;
  const changeLayoutSettings = (value: LayoutSettingsValue) => {
    if (adapter) setLayoutSettings({ ...value, tagsViewPersist: storedLayoutSettings.tagsViewPersist }, true);
    else setLayoutSettings(value);
  };

  useEffect(() => {
    if (adapter) return;
    let alive = true;
    const bootstrap = async () => {
      // The enterprise adapter owns its message-channel lifecycle; template mode bootstraps it here.
      const push = pushRuntimeRef.current ?? await import('@/utils/push');
      pushRuntimeRef.current = push;
      if (!alive) return;
      if (!getToken()) {
        push.closePush();
        pushStartedRef.current = false;
        history.replace(`/login?redirect=${encodeURIComponent(`${location.pathname}${location.search}`)}`);
        return;
      }
      await reloadMenus();
      if (alive) {
        if (!pushStartedRef.current) {
          await push.initMessageBox();
          if (!alive) return;
          push.initPush();
          pushStartedRef.current = true;
        }
      }
    };
    void bootstrap()
      .catch(error => {
        if (!alive) return;
        if (!isHandledRequestError(error)) {
          message.error(error.message || '加载用户信息失败');
        }
        pushRuntimeRef.current?.closePush();
        pushStartedRef.current = false;
        removeToken();
        clearUserInfo();
        clearMenus();
        resetTags();
        history.replace('/login');
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [adapter, clearMenus, clearUserInfo, location.pathname, location.search, reloadMenus, resetTags]);

  useEffect(() => {
    if (adapter) return;
    return () => pushRuntimeRef.current?.closePush();
  }, [adapter]);

  const appTitle = adapter?.title ?? appEnv.title;
  const brandTitle = adapter?.title ?? appEnv.logoTitle;
  const effectiveNavDark = layoutSettings.darkMode || layoutSettings.sideTheme === 'realDark';
  const appColors = useMemo(
    () =>
      layoutSettings.darkMode
        ? {
            bg: '#0f172a',
            surface: '#111827',
            surfaceMuted: '#1f2937',
            elevated: '#1f2937',
            border: '#334155',
            text: '#e5e7eb',
            textSecondary: '#94a3b8',
            primarySoft: 'rgba(64, 158, 255, 0.18)',
            link: '#409eff',
            linkStrong: '#69b1ff',
            linkSoft: 'rgba(64, 158, 255, 0.18)',
            linkBorder: 'rgba(64, 158, 255, 0.42)',
            textMuted: '#94a3b8',
            textDisabled: '#64748b',
            danger: '#ff7875',
            borderStrong: '#475569',
            borderSubtle: '#334155'
          }
        : {
            bg: '#f5f7fb',
            surface: '#fff',
            surfaceMuted: '#f8fafc',
            elevated: '#fff',
            border: '#edf0f5',
            text: '#172033',
            textSecondary: '#5d6b82',
            primarySoft: '#eaf3ff',
            link: '#1677ff',
            linkStrong: '#0958d9',
            linkSoft: '#e6f4ff',
            linkBorder: '#91caff',
            textMuted: '#8c8c8c',
            textDisabled: '#bfbfbf',
            danger: '#ff4d4f',
            borderStrong: '#d9d9d9',
            borderSubtle: '#e5e7eb'
          },
    [layoutSettings.darkMode]
  );
  const navColors = useMemo(() => {
    if (effectiveNavDark) {
      return {
        bg: '#111827',
        border: 'rgba(255, 255, 255, 0.08)',
        text: 'rgba(255, 255, 255, 0.72)',
        title: 'rgba(255, 255, 255, 0.92)',
        activeText: '#fff',
        actionHoverBg: 'rgba(255, 255, 255, 0.1)',
        menuHoverBg: 'rgba(255, 255, 255, 0.08)',
        menuSelectedBg: layoutSettings.theme,
        badgeShadow: '#111827'
      };
    }

    return {
      bg: '#fff',
      border: '#edf0f5',
      text: '#5d6b82',
      title: '#172033',
      activeText: layoutSettings.theme,
      actionHoverBg: 'rgba(23, 32, 51, 0.04)',
      menuHoverBg: 'rgba(23, 32, 51, 0.04)',
      menuSelectedBg: '#eaf3ff',
      badgeShadow: '#fff'
    };
  }, [layoutSettings.theme, effectiveNavDark]);
  const proLayoutKey = [
    layoutSettings.navType,
    layoutSettings.sideTheme,
    layoutSettings.darkMode ? 'dark' : 'light',
    layoutSettings.fixedHeader ? 'fixed' : 'static',
    layoutSettings.sidebarLogo ? 'logo' : 'no-logo'
  ].join(':');
  const proLayoutClassName =
    [
      layoutSettings.fixedHeader ? undefined : 'layout-header-static-react',
      effectiveNavDark ? 'layout-nav-dark-react' : 'layout-nav-light-react',
      layoutSettings.fullHeightTable ? 'layout-full-height-table-react' : undefined
    ]
      .filter(Boolean)
      .join(' ') || undefined;
  const proLayoutStyle = {
    '--layout-primary-react': layoutSettings.theme,
    '--layout-nav-bg-react': navColors.bg,
    '--layout-nav-border-react': navColors.border,
    '--layout-nav-text-react': navColors.text,
    '--layout-nav-title-react': navColors.title,
    '--layout-nav-active-text-react': navColors.activeText,
    '--layout-nav-action-hover-bg-react': navColors.actionHoverBg,
    '--layout-nav-menu-hover-bg-react': navColors.menuHoverBg,
    '--layout-nav-menu-selected-bg-react': navColors.menuSelectedBg,
    '--layout-nav-badge-shadow-react': navColors.badgeShadow,
    '--layout-collapsed-button-bg-react': effectiveNavDark ? navColors.bg : appColors.surface,
    '--layout-collapsed-button-hover-bg-react': effectiveNavDark ? '#1f2937' : navColors.actionHoverBg,
    backgroundColor: appColors.bg
  } as CSSProperties;
  const proLayoutContentStyle = {
    backgroundColor: appColors.bg,
    transition: 'background-color 0.2s ease'
  } as CSSProperties;
  const proLayoutToken = useMemo(() => {
    const pageContainerToken = {
      bgLayout: appColors.bg,
      pageContainer: {
        colorBgPageContainer: appColors.bg,
        colorBgPageContainerFixed: appColors.surface
      }
    };

    if (!effectiveNavDark) {
      return {
        ...pageContainerToken,
        header: {
          colorBgHeader: navColors.bg,
          colorBgScrollHeader: navColors.bg,
          colorHeaderTitle: navColors.title,
          colorTextMenu: navColors.text,
          colorTextMenuSecondary: '#697386',
          colorTextMenuSelected: navColors.title,
          colorTextMenuActive: navColors.title,
          colorBgMenuItemHover: navColors.menuHoverBg,
          colorBgMenuItemSelected: 'transparent',
          colorTextRightActionsItem: navColors.text,
          colorBgRightActionsItemHover: navColors.actionHoverBg
        },
        sider: {
          colorBgCollapsedButton: appColors.surface,
          colorTextCollapsedButton: navColors.text,
          colorTextCollapsedButtonHover: navColors.title,
          colorMenuBackground: navColors.bg,
          colorMenuItemDivider: navColors.border,
          colorBgMenuItemHover: navColors.menuHoverBg,
          colorBgMenuItemSelected: navColors.menuSelectedBg,
          colorTextMenuItemHover: navColors.title,
          colorTextMenuSelected: layoutSettings.theme,
          colorTextMenuActive: navColors.title,
          colorTextMenu: navColors.text,
          colorTextMenuSecondary: '#697386',
          colorTextMenuTitle: navColors.title,
          colorTextSubMenuSelected: layoutSettings.theme
        }
      };
    }

    return {
      ...pageContainerToken,
      header: {
        colorBgHeader: navColors.bg,
        colorBgScrollHeader: navColors.bg,
        colorHeaderTitle: navColors.title,
        colorTextMenu: navColors.text,
        colorTextMenuSecondary: 'rgba(255, 255, 255, 0.48)',
        colorTextMenuSelected: navColors.activeText,
        colorTextMenuActive: navColors.activeText,
        colorBgMenuItemHover: navColors.menuHoverBg,
        colorBgMenuItemSelected: 'rgba(255, 255, 255, 0.12)',
        colorTextRightActionsItem: navColors.text,
        colorBgRightActionsItemHover: navColors.actionHoverBg
      },
      sider: {
        colorBgCollapsedButton: appColors.surface,
        colorTextCollapsedButton: navColors.text,
        colorTextCollapsedButtonHover: navColors.activeText,
        colorMenuBackground: navColors.bg,
        colorMenuItemDivider: navColors.border,
        colorBgMenuItemHover: navColors.menuHoverBg,
        colorBgMenuItemSelected: navColors.menuSelectedBg,
        colorTextMenuItemHover: navColors.activeText,
        colorTextMenuSelected: navColors.activeText,
        colorTextMenuActive: navColors.activeText,
        colorTextMenu: navColors.text,
        colorTextMenuSecondary: 'rgba(255, 255, 255, 0.48)',
        colorTextMenuTitle: navColors.title,
        colorTextSubMenuSelected: navColors.activeText
      }
    };
  }, [appColors, layoutSettings.theme, navColors, effectiveNavDark]);
  const renderLayoutBrand = (logo: ReactNode, _title: ReactNode, props?: { collapsed?: boolean }) => (
    <span className="layout-brand-link">
      {logo}
      {!props?.collapsed && <span className="layout-brand-title">{brandTitle}</span>}
    </span>
  );
  const menuHeaderRender = !layoutSettings.sidebarLogo || layoutSettings.navType === 'mix' ? false : renderLayoutBrand;
  const headerTitleRender = layoutSettings.sidebarLogo ? renderLayoutBrand : false;
  const routesByPath = useMemo(() => new Map(flattenBackendRoutes(backendRoutes).map(route => [route.fullPath, route])), [backendRoutes]);
  const currentTitle = adapter
    ? adapter.resolveRouteMeta(location.pathname, location.search)?.title
    : routesByPath.get(location.pathname)?.meta?.title;
  const navigateMenu: MenuProps['onClick'] = ({ key }) => {
    if (isHttp(key)) {
      window.open(key, '_blank', 'noopener,noreferrer');
      return;
    }
    history.push(appendRouteQuery(key, routesByPath.get(key)?.query));
  };

  useEffect(() => {
    document.title = layoutSettings.dynamicTitle && currentTitle ? `${currentTitle} - ${appTitle}` : appTitle;
  }, [appTitle, currentTitle, layoutSettings.dynamicTitle]);

  useEffect(() => {
    dayjs.locale(appLocale === 'zh_CN' ? 'zh-cn' : 'en');
  }, [appLocale]);

  useLayoutEffect(() => {
    document.documentElement.style.setProperty('--layout-primary-react', layoutSettings.theme);
    document.documentElement.style.setProperty('--layout-radius-react', `${layoutSettings.radiusBase}px`);
    document.documentElement.style.setProperty('--layout-nav-bg-react', navColors.bg);
    document.documentElement.style.setProperty('--layout-nav-border-react', navColors.border);
    document.documentElement.style.setProperty('--layout-nav-text-react', navColors.text);
    document.documentElement.style.setProperty('--layout-nav-title-react', navColors.title);
    document.documentElement.style.setProperty('--layout-nav-active-text-react', navColors.activeText);
    document.documentElement.style.setProperty('--layout-nav-action-hover-bg-react', navColors.actionHoverBg);
    document.documentElement.style.setProperty('--layout-nav-menu-hover-bg-react', navColors.menuHoverBg);
    document.documentElement.style.setProperty('--layout-nav-menu-selected-bg-react', navColors.menuSelectedBg);
    document.documentElement.style.setProperty('--layout-nav-badge-shadow-react', navColors.badgeShadow);
    document.documentElement.style.setProperty('--app-bg-react', appColors.bg);
    document.documentElement.style.setProperty('--app-surface-react', appColors.surface);
    document.documentElement.style.setProperty('--app-surface-muted-react', appColors.surfaceMuted);
    document.documentElement.style.setProperty('--app-border-react', appColors.border);
    document.documentElement.style.setProperty('--app-text-react', appColors.text);
    document.documentElement.style.setProperty('--app-text-secondary-react', appColors.textSecondary);
    document.documentElement.style.setProperty('--app-primary-soft-react', appColors.primarySoft);
    document.documentElement.style.setProperty('--app-link-react', appColors.link);
    document.documentElement.style.setProperty('--app-link-strong-react', appColors.linkStrong);
    document.documentElement.style.setProperty('--app-link-soft-react', appColors.linkSoft);
    document.documentElement.style.setProperty('--app-link-border-react', appColors.linkBorder);
    document.documentElement.style.setProperty('--app-text-muted-react', appColors.textMuted);
    document.documentElement.style.setProperty('--app-text-disabled-react', appColors.textDisabled);
    document.documentElement.style.setProperty('--app-danger-react', appColors.danger);
    document.documentElement.style.setProperty('--app-border-strong-react', appColors.borderStrong);
    document.documentElement.style.setProperty('--app-border-subtle-react', appColors.borderSubtle);
    document.body.style.backgroundColor = appColors.bg;
  }, [appColors, layoutSettings.radiusBase, layoutSettings.theme, navColors]);

  useLayoutEffect(() => {
    document.body.classList.remove(
      'layout-nav-dark-react',
      'layout-nav-light-react',
      'layout-dark-mode-react',
      'layout-light-mode-react'
    );
    document.body.classList.add(effectiveNavDark ? 'layout-nav-dark-react' : 'layout-nav-light-react');
    document.body.classList.add(layoutSettings.darkMode ? 'layout-dark-mode-react' : 'layout-light-mode-react');
    document.documentElement.classList.toggle('dark', layoutSettings.darkMode);
    document.documentElement.dataset.theme = layoutSettings.darkMode ? 'dark' : 'light';
    return () => {
      document.body.classList.remove(
        'layout-nav-dark-react',
        'layout-nav-light-react',
        'layout-dark-mode-react',
        'layout-light-mode-react'
      );
      document.documentElement.classList.remove('dark');
      delete document.documentElement.dataset.theme;
    };
  }, [layoutSettings.darkMode, effectiveNavDark]);

  const userMenu: MenuProps['items'] = [
    {
      key: 'profile',
      icon: <UserOutlined aria-hidden="true" />,
      label: adapter?.profile.title ?? '个人中心',
      onClick: () => history.push(adapter?.profile.path ?? '/user/profile')
    },
    {
      key: 'setting',
      icon: <SettingOutlined aria-hidden="true" />,
      label: '布局设置',
      onClick: () => setSettingsOpen(true)
    },
    {
      type: 'divider'
    },
    {
      key: 'logout',
      icon: <LogoutOutlined aria-hidden="true" />,
      label: '退出登录',
      onClick: async () => {
        if (adapter) { await adapter.onLogout(); return; }
        try {
          await logout();
        } finally {
          pushRuntimeRef.current?.closePush();
          pushStartedRef.current = false;
          removeToken();
          clearUserInfo();
          clearMenus();
          resetTags();
          history.replace('/login');
        }
      }
    }
  ];

  if (loading) {
    return (
      <div style={{ display: 'grid', minHeight: '100vh', placeItems: 'center' }}>
        <Spin size="large" />
      </div>
    );
  }

  const accountName = adapter ? adapter.identity.title : userInfo?.user.nickName || userInfo?.user.userName;
  const layoutActions = [
    <Tooltip key="doc" title="文档">
      <Button
        type="text"
        className="layout-action-button"
        icon={<QuestionCircleOutlined />}
        aria-label="文档"
        onClick={() => window.open('https://plus-doc.dromara.org/', '_blank', 'noopener,noreferrer')}
      />
    </Tooltip>,
    <Screenfull key="screenfull" />,
    <LocaleSelect key="locale" value={appLocale} onChange={setAppLocale} />,
    <SizeSelect key="size" value={componentSize} onChange={setComponentSize} />,
    <Tooltip key="setting" title="布局设置">
      <Button
        type="text"
        className="layout-action-button"
        icon={<SettingOutlined />}
        aria-label="布局设置"
        onClick={() => setSettingsOpen(true)}
      />
    </Tooltip>
  ];

  return (
    <ConfigProvider
      key={layoutSettings.darkMode ? 'app-dark' : 'app-light'}
      componentSize={componentSize}
      locale={appLocale === 'zh_CN' ? zhCN : enUS}
      theme={{
        algorithm: layoutSettings.darkMode ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm,
        token: {
          colorPrimary: layoutSettings.theme,
          borderRadius: layoutSettings.radiusBase,
          colorBgLayout: appColors.bg,
          colorBgContainer: appColors.surface,
          colorBgElevated: appColors.elevated
        }
      }}
    >
      <ProLayout
        key={proLayoutKey}
        className={proLayoutClassName}
        style={proLayoutStyle}
        title={layoutSettings.sidebarLogo ? brandTitle : false}
        logo={layoutSettings.sidebarLogo ? <img className="layout-logo-mark" src={appLogo} alt="logo" /> : false}
        colorPrimary={layoutSettings.theme}
        token={proLayoutToken}
        layout={layoutSettings.navType}
        contentStyle={proLayoutContentStyle}
        navTheme="light"
        theme={effectiveNavDark ? 'dark' : 'light'}
        menuProps={{ theme: effectiveNavDark ? 'dark' : 'light', onClick: navigateMenu }}
        fixedHeader={layoutSettings.fixedHeader}
        menuHeaderRender={menuHeaderRender}
        menuRender={({ isMobile }, menu) => isMobile ? menu : <div className="layout-desktop-menu">{menu}</div>}
        headerTitleRender={headerTitleRender}
        location={{ pathname: adapter?.activeMenuPath?.(location.pathname) ?? location.pathname }}
        route={{ path: '/', routes: adapter ? menuData : [{ path: '/index', name: '首页', icon: routeIcon('dashboard') }, ...menuData] }}
        onMenuHeaderClick={adapter ? event => { event.preventDefault(); history.push(adapter.home.fullPath); } : undefined}
        menuItemRender={(item) => <span className="layout-menu-link">{menuNode(item as RuntimeMenuItem)}</span>}
        subMenuItemRender={(item) => menuNode(item as RuntimeMenuItem)}
        avatarProps={{
          src: (adapter ? adapter.identity.avatarUrl : userInfo?.user.avatarUrl) || defaultAvatar,
          render: ({ src }) => (
            <Dropdown menu={{ items: userMenu }} placement="bottomRight" trigger={['click']}>
              <Button
                type="text"
                size="large"
                aria-label={accountName ? `${accountName}的账号菜单` : '账号菜单'}
                icon={<Avatar size={28} src={src} />}
              >
                {accountName && <span className="layout-account-name">{accountName}</span>}
              </Button>
            </Dropdown>
          )
        }}
        actionsRender={({ isMobile }) => [
          <MenuSearch key="search" routes={adapter?.routes} />,
          ...(adapter ? adapter.extraActions ?? [] : [<MessageBox key="message" userId={userInfo?.user.userId} />]),
          ...(isMobile ? [
            <Popover key="more" placement="bottomRight" trigger="click" content={<Space wrap>{layoutActions}</Space>}>
              <Button type="text" className="layout-action-button" icon={<EllipsisOutlined />} aria-label="更多操作" />
            </Popover>
          ] : [
            <span key="desktop-actions" className="layout-desktop-actions">{layoutActions}</span>
          ])
        ]}
      >
        {layoutSettings.tagsView && (
          <TagsView
            persist={layoutSettings.tagsViewPersist}
            showIcon={layoutSettings.tagsIcon}
            adapter={tagsAdapter}
            onRefresh={() => setRefreshKey(value => value + 1)}
          />
        )}
        {/* React 19.3 ViewTransition 页面切换过渡动画 不支持的浏览器自动降级为无动画 */}
        {adapter?.statusBanner}
        {adapter ? (
          <div className="enterprise-body" key={`${adapter.sessionKey}:${refreshKey}`}><Outlet /></div>
        ) : layoutSettings.tagsView ? (
          /* Activity 标签页缓存 切换标签隐藏而非卸载 保留页面状态(对标 Vue keep-alive) */
          <ViewTransition>
            <KeepAliveTabs refreshKey={refreshKey} />
          </ViewTransition>
        ) : (
          <ViewTransition>
            <Outlet key={`${location.pathname}${location.search}:${refreshKey}`} />
          </ViewTransition>
        )}
      </ProLayout>
      <LayoutSettings
        open={settingsOpen}
        value={layoutSettings}
        onChange={changeLayoutSettings}
        onOpenChange={setSettingsOpen}
        allowTagPersistence={!adapter}
        onReset={adapter ? () => resetLayoutSettings(true) : undefined}
      />
    </ConfigProvider>
  );
}
