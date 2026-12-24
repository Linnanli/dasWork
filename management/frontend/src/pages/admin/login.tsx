import { LockOutlined, SafetyOutlined, UserOutlined } from '@ant-design/icons';
import { LoginForm } from '@ant-design/pro-components';
import { history } from '@umijs/max';
import { Button, Form, Input, Tabs, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { enterpriseLogin, resetLogin, type SessionResult } from '@/api/enterprise';
import { EnterpriseError, errorText } from '@/api/enterprise/request';
import AuthLayout from '@/components/layout/AuthLayout';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { Feedback, loginRules } from './common';

export function acceptSession(session: SessionResult) {
  useEnterpriseStore.getState().setSession(session.token, { ...session.user, purpose: session.purpose, expiresAt: session.expiresAt });
  history.replace(session.purpose === 'PASSWORD_CHANGE' ? '/admin/change-password' : session.user.role === 'EMPLOYEE' ? '/admin/skills-hub' : '/system/user');
}

export default function EnterpriseLoginPage() {
  const [form] = Form.useForm<{ login: string; password: string; code: string }>();
  const [mode, setMode] = useState('password');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [waitUntil, setWaitUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const wait = Math.max(0, Math.ceil((waitUntil - now) / 1000));
  const submit = async (values: { login: string; password: string; code: string }) => {
    setBusy(true); setError(undefined);
    try {
      const result = mode === 'password' ? await enterpriseLogin({ login: values.login.trim(), password: values.password }) : await resetLogin({ login: values.login.trim(), code: values.code });
      acceptSession(result);
    } catch (failure) {
      setError(errorText(failure));
      if (failure instanceof EnterpriseError) {
        const seconds = (failure.details as { retryAfterSeconds?: number } | undefined)?.retryAfterSeconds;
        if (seconds) setWaitUntil(Date.now() + seconds * 1000);
      }
      form.setFieldsValue({ password: '', code: '' });
    } finally { setBusy(false); }
  };
  return <AuthLayout>
    <LoginForm
      title="登录企业管理端"
      subTitle="使用企业账号登录"
      form={form} layout="vertical" onFinish={submit} autoComplete="off" submitter={false}
      actions={<Typography.Paragraph type="secondary">普通员工登录后可访问插件中心。凭据过期请联系企业管理员；全部管理员失联请由部署负责人使用既定恢复流程。</Typography.Paragraph>}
    >
      <Tabs activeKey={mode} items={[{ key: 'password', label: '账号密码登录' }, { key: 'reset', label: '使用重置码' }]} onChange={key => { setMode(key); setError(undefined); form.setFieldsValue({ password: '', code: '' }); }} />
      <Feedback error={error} />
      <Form.Item name="login" label="登录账号" rules={loginRules}><Input size="large" prefix={<UserOutlined />} maxLength={64} autoFocus autoComplete="username" /></Form.Item>
      {mode === 'password' ? <Form.Item name="password" label="密码" rules={[{ required: true }]}><Input.Password size="large" prefix={<LockOutlined />} autoComplete="current-password" /></Form.Item> : <Form.Item name="code" label="一次性重置码" rules={[{ required: true }]}><Input.Password size="large" prefix={<SafetyOutlined />} autoComplete="off" /></Form.Item>}
      <Button type="primary" htmlType="submit" block size="large" loading={busy} disabled={wait > 0}>{wait ? `${wait} 秒后重试` : mode === 'password' ? '登录' : '验证重置码'}</Button>
    </LoginForm>
  </AuthLayout>;
}
