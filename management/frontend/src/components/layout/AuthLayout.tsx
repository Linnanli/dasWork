import type { ReactNode } from 'react';
import { appEnv } from '@/utils/env';

interface AuthLayoutProps {
  children: ReactNode;
  toolbar?: ReactNode;
  title?: string;
  description?: string;
  highlights?: readonly string[];
  metrics?: readonly { value: string; label: string }[];
}

export default function AuthLayout({
  children,
  toolbar,
  title = appEnv.title,
  description = '管理企业的组织、人员与账号，按固定角色配置管理范围。',
  highlights = ['用户管理', '账号管理', '部门范围', '操作历史'],
  metrics = [
    { value: '三类角色', label: '企业管理员、部门管理员、普通员工' },
    { value: '部门范围', label: '独立配置管理员的管理范围' },
    { value: '操作可追溯', label: '记录组织与账号变更' }
  ]
}: AuthLayoutProps) {
  return (
    <div className="login-page">
      {toolbar && <div className="auth-locale-select">{toolbar}</div>}
      <section className="login-brand">
        <h1>{title}</h1>
        <p>{description}</p>
        <div className="login-brand-highlights">
          {highlights.map(item => <span key={item}>{item}</span>)}
        </div>
        <div className="login-brand-metrics">
          {metrics.map(item => (
            <article key={item.label}>
              <strong>{item.value}</strong>
              <span>{item.label}</span>
            </article>
          ))}
        </div>
      </section>
      <section className="login-panel">
        <div className="login-panel-inner">{children}</div>
      </section>
    </div>
  );
}
