import { history, Outlet, useLocation } from '@umijs/max';
import { Button, ConfigProvider, Result, Spin } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { createContext, useCallback, useContext, useEffect, useEffectEvent, useState } from 'react';
import { setupStatus, type SetupStatus } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import './admin.less';

const ModeContext = createContext<{ status?: SetupStatus; refresh: () => Promise<SetupStatus> }>({ refresh: setupStatus });
export const useEnterpriseMode = () => useContext(ModeContext);

const enterpriseValidateMessages = {
  ...zhCN.Form?.defaultValidateMessages,
  types: {
    string: '${label}须为文本',
    method: '${label}格式不正确',
    array: '${label}须为列表',
    object: '${label}格式不正确',
    number: '${label}须为数字',
    date: '${label}日期格式不正确',
    boolean: '${label}须为是或否',
    integer: '${label}须为整数',
    float: '${label}须为数字',
    regexp: '${label}正则表达式格式不正确',
    email: '${label}格式不正确，请填写有效的邮箱地址',
    url: '${label}格式不正确，请填写有效的网址',
    hex: '${label}须为十六进制值'
  }
};

export default function EnterpriseModeGate() {
  // This common route layout runs inside the Router and blocks child layouts until deployment mode is known.
  const { pathname } = useLocation();
  const token = useEnterpriseStore(state => state.token);
  const [status, setStatus] = useState<SetupStatus>();
  const [error, setError] = useState<string>();
  const refresh = useCallback(async () => {
    setError(undefined);
    try { const value = await setupStatus(); useEnterpriseStore.getState().setDeploymentMode(value.mode); setStatus(value); return value; }
    catch (failure) { setError(errorText(failure)); throw failure; }
  }, []);
  const refreshOnMount = useEffectEvent(refresh);
  // oxlint-disable-next-line react/set-state-in-effect -- Bootstrap reads the external deployment state before mounting routes.
  useEffect(() => { void refreshOnMount().catch(() => undefined); }, []);
  let redirect: string | undefined;
  if (status?.mode === 'ENTERPRISE') {
    if (status.state === 'NOT_INITIALIZED' && pathname !== '/admin/setup') redirect = '/admin/setup';
    if (status.state === 'READY') {
      if (pathname === '/admin/setup' || pathname === '/login' || pathname === '/register' || pathname.startsWith('/social-callback')) redirect = '/admin/login';
      else if (!token && pathname !== '/admin/login') redirect = '/admin/login';
    }
  }
  useEffect(() => { if (redirect) history.replace(redirect); }, [redirect]);
  if (error) return <Result status="error" title="无法确认系统初始化状态" subTitle={error} extra={<Button onClick={() => void refresh().catch(() => undefined)}>重新连接</Button>} />;
  if (!status || redirect) return <div className="enterprise-loading"><Spin tip="正在读取系统状态" /></div>;
  if (status.state === 'BLOCKED') return <Result status="warning" title="系统状态需要核对" subTitle="初始化标记与账号记录不一致，或恢复尚未核对。请联系部署负责人，当前不能开放登录。" extra={<Button onClick={() => void refresh().catch(() => undefined)}>重新检查</Button>} />;
  if (status.mode === 'TEMPLATE' && pathname.startsWith('/admin/')) return <Result status="info" title="当前为模板联测部署" subTitle="此部署未启用企业业务模式。企业验收使用独立空数据库。" extra={<Button onClick={() => history.replace('/login')}>进入模板登录</Button>} />;
  return <ModeContext.Provider value={{ status, refresh }}>{status.mode === 'ENTERPRISE'
    ? <ConfigProvider locale={zhCN} form={{ validateMessages: enterpriseValidateMessages }}><Outlet /></ConfigProvider>
    : <Outlet />}</ModeContext.Provider>;
}
