import { useState } from 'react';
import { useLocation } from '@umijs/max';
import { nativeSubjectUuid } from '@/api/enterprise/nativeSubjectTypes';
import BudgetView from './BudgetView';
import BudgetManagement from './BudgetManagement';
import DepartmentUsage from './DepartmentUsage';
import { Alert, Button, Card, Empty, Form, Input, Pagination, Radio, Result, Select, Space, Spin, Typography } from 'antd';
import { listDepartments, listPeople } from '@/api/enterprise';
import { getCurrentBudget, type BudgetSubjectType, type CurrentBudgetView } from '@/api/enterprise/budgets';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { budgetIdentityKey, canReadBudget, useBudgetRead } from './useBudgetRead';
import type { BudgetFailure } from './budgetObservation';
import './budgets.less';

function BudgetPage({ administrator }: { administrator: boolean }) {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const queryType = params.get('subjectType'), queryId = params.get('subjectId'), queryOperation = params.get('operationId');
  const initialScope = administrator && ['ENTERPRISE', 'DEPARTMENT', 'USER'].includes(queryType ?? '') && /^[1-9][0-9]{0,18}$/.test(queryId ?? '')
    ? { type: queryType as BudgetSubjectType, id: queryId! } : undefined;
  const [type, setType] = useState<BudgetSubjectType>(initialScope?.type ?? (administrator ? 'ENTERPRISE' : 'DEPARTMENT'));
  const [subjectId, setSubjectId] = useState<string | undefined>(initialScope?.id ?? (administrator ? '1' : undefined));
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [choicesEpoch, setChoicesEpoch] = useState(0);
  const [notice, setNotice] = useState<string>();
  const [denied, setDenied] = useState(false);
  const clear = (kind: BudgetFailure) => {
    if (kind === 'ACCESS_LOST') setDenied(true);
    if (kind === 'OBJECT_LOST') {
      setSubjectId(undefined);
      setNotice('对象已不可见，请重新选择。旧预算数据已清除。');
    }
    if (kind === 'OBJECT_LOST' || kind === 'SCOPE_CHANGED') setChoicesEpoch(value => value + 1);
  };
  const departments = useBudgetRead(`departments:${choicesEpoch}`, listDepartments, type === 'DEPARTMENT' && !denied, kind => {
    if (kind === 'ACCESS_LOST') setDenied(true);
  });
  const people = useBudgetRead(`people:${choicesEpoch}:${search}:${page}`, () => listPeople({ page, pageSize: 20, search }), type === 'USER' && !denied, kind => {
    if (kind === 'ACCESS_LOST') setDenied(true);
  });
  const budget = useBudgetRead(`${type}:${subjectId}`, () => getCurrentBudget({ subjectType: type, subjectId: subjectId! }), !!subjectId && !denied, clear);
  if (denied) return <Result status="403" title="预算查看权限已失效" subTitle="旧预算数据已清除。请重新登录或联系企业管理员。" />;
  const choose = (id?: string) => { setNotice(undefined); setSubjectId(id); };
  return <main className="enterprise-budgets-page">
    <Typography.Title level={3}>当前预算</Typography.Title>
    <Typography.Paragraph type="secondary">查看当前业务对象适用的企业、全部祖先部门、直接部门及员工限制。仅显示当前原生来源。</Typography.Paragraph>
    <Card size="small">
      <Form layout="vertical">
        <Form.Item label="业务对象类型">
          <Radio.Group value={type} onChange={event => {
            setType(event.target.value); choose(event.target.value === 'ENTERPRISE' ? '1' : undefined); setSearch(''); setPage(1);
          }} options={[
            ...(administrator ? [{ value: 'ENTERPRISE', label: '企业' }] : []),
            { value: 'DEPARTMENT', label: '部门' }, { value: 'USER', label: '员工' }
          ]} />
        </Form.Item>
        {type === 'DEPARTMENT' && <Form.Item label="可见部门">
          <Select virtual={false} aria-label="可见部门" value={subjectId} onChange={choose} allowClear showSearch
            optionFilterProp="label" loading={departments.loading} placeholder="请选择可见部门"
            options={departments.data?.items.map(item => ({ value: item.id, label: `${item.name} · ${item.code}` }))} />
        </Form.Item>}
        {type === 'USER' && <>
          <Form.Item label="搜索可见员工"><Input.Search aria-label="搜索可见员工" placeholder="姓名或账号" maxLength={80}
            key={type} onSearch={value => { setSearch(value.trim()); setPage(1); choose(); }} enterButton="搜索" allowClear /></Form.Item>
          <Form.Item label="可见员工"><Select virtual={false} aria-label="可见员工" value={subjectId} onChange={choose} allowClear
            loading={people.loading} placeholder="请选择可见员工"
            options={people.data?.items.map(item => ({ value: item.id, label: `${item.name} · ${item.login}` }))} /></Form.Item>
          <Pagination size="small" current={page} total={people.data?.total ?? 0} pageSize={20} showSizeChanger={false}
            onChange={value => { setPage(value); choose(); }} />
        </>}
      </Form>
      <Space wrap><Button onClick={() => { void budget.refresh(); void departments.refresh(); void people.refresh(); }}>刷新来源</Button>
        {type === 'ENTERPRISE' && !subjectId && <Button onClick={() => choose('1')}>重新查询当前企业</Button>}
        <Typography.Text type="secondary">前台每 60 秒读取，页面隐藏时暂停。</Typography.Text></Space>
    </Card>
    {(departments.error || people.error) && <Alert type="warning" title="对象列表读取失败" description={departments.error || people.error} />}
    {notice && <Alert type="warning" title={notice} />}
    {budget.error && <Alert type="warning" title={budget.failure === 'SCOPE_CHANGED' ? '组织或预算范围已变化，旧数据已清除，正在重新查询' : '预算来源读取失败'}
      description={budget.data ? `保留上次读取结果和原读取时间，数据可能过期。${budget.error}` : budget.error} />}
    {budget.loading && <Spin tip="正在读取预算来源"><div className="budget-loading" /></Spin>}
    {administrator && subjectId && budget.data && <BudgetManagement key={`${type}:${subjectId}`} scope={{ subjectType: type, subjectId }} view={budget.data} sourceStale={!!budget.error}
      initialOperation={initialScope?.type === type && initialScope.id === subjectId && nativeSubjectUuid(queryOperation) ? queryOperation : undefined}
      onRefresh={() => void budget.refresh()} onDenied={() => setDenied(true)} />}
    {budget.data && <BudgetView view={budget.data} retained={!!budget.error} />}
    {type === 'DEPARTMENT' && subjectId && <DepartmentUsage key={subjectId} departmentId={subjectId} onClear={clear} />}
    {!subjectId && !notice && <Empty description="请选择一个可见业务对象" />}
  </main>;
}

export default function EnterpriseBudgetsPage() {
  const location = useLocation();
  const identity = useEnterpriseStore(state => state.identity);
  const generation = useEnterpriseStore(state => state.generation);
  if (!canReadBudget(identity)) return <Result status="403" title="无预算查看权限" />;
  return <BudgetPage key={`${generation}:${budgetIdentityKey(identity)}:${location.search}`} administrator={identity?.role === 'ENTERPRISE_ADMIN'} />;
}
