import { LockOutlined, UserOutlined } from '@ant-design/icons';
import { LoginForm } from '@ant-design/pro-components';
import { history } from '@umijs/max';
import { Button, Form, Input } from 'antd';
import { useState } from 'react';
import { initialize } from '@/api/enterprise';
import { errorText, isUnknownResult } from '@/api/enterprise/request';
import AuthLayout from '@/components/layout/AuthLayout';
import { Feedback, loginRules, passwordRules } from './common';
import { useEnterpriseMode } from './ModeGate';

interface SetupForm { enterpriseName: string; login: string; name: string; password: string; confirmPassword: string }
export default function SetupPage() {
  const [form] = Form.useForm<SetupForm>();
  const { refresh } = useEnterpriseMode();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [unknown, setUnknown] = useState(false);
  const [commandId] = useState(() => crypto.randomUUID());
  const check = async () => { const state = await refresh(); if (state.state === 'READY') history.replace('/admin/login'); else if (state.state === 'NOT_INITIALIZED') { setUnknown(false); setError('尚未完成初始化，可以重新提交。'); } };
  const submit = async (values: SetupForm) => {
    setBusy(true); setError(undefined);
    try { await initialize({ ...values, enterpriseName: values.enterpriseName.trim(), login: values.login.trim(), name: values.name.trim(), commandId }); await refresh(); history.replace('/admin/login'); }
    catch (failure) { setError(errorText(failure)); setUnknown(isUnknownResult(failure)); form.setFieldsValue({ password: '', confirmPassword: '' }); }
    finally { setBusy(false); }
  };
  return <AuthLayout>
    <LoginForm<SetupForm>
      title="初始化企业管理端"
      subTitle="将企业、根部门和首位管理员同步到 LiteLLM，初始预算不限额。请确保 LiteLLM 服务可用。"
      form={form} layout="vertical" onFinish={submit} autoComplete="off" submitter={false}
    >
      <Feedback error={error}>{unknown && <Button onClick={() => void check().catch(failure => setError(errorText(failure)))}>查询初始化结果</Button>}</Feedback>
      <Form.Item name="enterpriseName" label="企业名称" rules={[{ required: true, whitespace: true, max: 80, message: '请输入1–80字的企业名称' }]}><Input size="large" maxLength={80} autoFocus placeholder="作为组织结构中的企业根部门名称" /></Form.Item>
      <Form.Item name="login" label="登录账号" rules={loginRules}><Input size="large" prefix={<UserOutlined />} maxLength={64} /></Form.Item>
      <Form.Item name="name" label="姓名" rules={[{ required: true, whitespace: true, max: 80 }]}><Input size="large" maxLength={80} /></Form.Item>
      <Form.Item name="password" label="个人密码" rules={passwordRules}><Input.Password size="large" prefix={<LockOutlined />} autoComplete="new-password" /></Form.Item>
      <Form.Item name="confirmPassword" label="确认密码" dependencies={['password']} rules={[{ required: true }, { validator: async (_, value) => { if (value !== form.getFieldValue('password')) throw new Error('两次输入的密码不一致'); } }]}><Input.Password size="large" prefix={<LockOutlined />} autoComplete="new-password" /></Form.Item>
      <Button type="primary" htmlType="submit" block size="large" loading={busy} disabled={unknown}>初始化企业</Button>
    </LoginForm>
  </AuthLayout>;
}
