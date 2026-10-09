import { LockOutlined } from '@ant-design/icons';
import { LoginForm } from '@ant-design/pro-components';
import { history } from '@umijs/max';
import { Alert, Button, Form, Input, Result, Space, Spin } from 'antd';
import { useEffect, useState } from 'react';
import { changePassword, enterpriseLogout, enterpriseMe } from '@/api/enterprise';
import { errorText, isUnknownResult } from '@/api/enterprise/request';
import AuthLayout from '@/components/layout/AuthLayout';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { Feedback, passwordRules } from './common';
import { acceptSession } from './login';

export default function ChangePasswordPage() {
  const token = useEnterpriseStore(state => state.token);
  const identity = useEnterpriseStore(state => state.identity);
  const [form] = Form.useForm<{ password: string; confirmPassword: string }>();
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string>();
  const [unknown, setUnknown] = useState(false);
  const [commandId, setCommandId] = useState(() => crypto.randomUUID());
  useEffect(() => {
    if (!token) { form.resetFields(); history.replace('/admin/login'); return; }
    let alive = true;
    void enterpriseMe().then(user => { if (alive) { useEnterpriseStore.getState().setIdentity(user); setReady(true); } }).catch(failure => { if (alive) setError(errorText(failure)); });
    return () => { alive = false; form.resetFields(); };
  }, [form, token]);
  const submit = async (values: { password: string; confirmPassword: string }) => {
    setBusy(true); setError(undefined);
    try { const session = await changePassword({ ...values, commandId }); form.resetFields(); acceptSession(session); }
    catch (failure) { setError(errorText(failure)); setUnknown(isUnknownResult(failure)); if (!isUnknownResult(failure)) setCommandId(crypto.randomUUID()); }
    finally { setBusy(false); }
  };
  const verifyByLogin = () => { form.resetFields(); useEnterpriseStore.getState().clearSession(); history.replace('/admin/login'); };
  if (!token) return null;
  if (!ready && !error) return <AuthLayout><div className="enterprise-loading"><Spin /></div></AuthLayout>;
  if (!ready) return <AuthLayout><Result status="error" title="无法验证改密会话" subTitle={error} extra={<Button onClick={() => history.replace('/admin/login')}>返回登录</Button>} /></AuthLayout>;
  return <AuthLayout>
    <LoginForm
      title="设置个人密码"
      subTitle="完成个人密码设置前不能访问业务"
      form={form} layout="vertical" onFinish={submit} autoComplete="off" submitter={false}
    >
      <Alert type="info" showIcon title={`账号：${identity?.login || ''}`} description={identity?.expiresAt ? `临时凭据截止：${new Date(identity.expiresAt).toLocaleString('zh-CN')}` : '完成个人密码设置前不能访问业务。'} style={{ marginBottom: 16 }} />
      <Feedback error={error}>{unknown && <><p>改密成功会撤销旧会话。请使用本次新密码重新登录验证；不重复提交或缓存密码。</p><Button onClick={verifyByLogin}>返回登录验证新密码</Button></>}</Feedback>
      <Form.Item name="password" label="新密码" rules={passwordRules}><Input.Password size="large" prefix={<LockOutlined />} autoComplete="new-password" autoFocus /></Form.Item>
      <Form.Item name="confirmPassword" label="确认密码" dependencies={['password']} rules={[{ required: true }, { validator: async (_, value) => { if (value !== form.getFieldValue('password')) throw new Error('两次输入的密码不一致'); } }]}><Input.Password size="large" prefix={<LockOutlined />} autoComplete="new-password" /></Form.Item>
      <Space><Button type="primary" htmlType="submit" size="large" loading={busy} disabled={unknown}>保存个人密码</Button><Button size="large" onClick={() => void enterpriseLogout().finally(() => { form.resetFields(); useEnterpriseStore.getState().clearSession(); history.replace('/admin/login'); })}>退出</Button></Space>
    </LoginForm>
  </AuthLayout>;
}
