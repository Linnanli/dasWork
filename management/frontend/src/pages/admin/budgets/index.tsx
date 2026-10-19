import { useState } from 'react';
import { useLocation } from '@umijs/max';
import { nativeSubjectUuid } from '@/api/enterprise/nativeSubjectTypes';
import BudgetManagement, { budgetSyncLabel } from './BudgetManagement';
import { Alert, Button, Card, Descriptions, Empty, Form, Input, Pagination, Radio, Result, Select, Space, Spin, Tag, Typography } from 'antd';
import { listDepartments, listPeople } from '@/api/enterprise';
import { getCurrentBudget, type BudgetLayer, type BudgetSubjectType, type CurrentBudgetView } from '@/api/enterprise/budgets';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { budgetIdentityKey, canReadBudget, useBudgetRead } from './useBudgetRead';
import type { BudgetFailure } from './budgetObservation';
import './budgets.less';

const status: Record<string, string> = {
  OBSERVED: '已读取原生来源', UNVERIFIED: '未核验', UNKNOWN: '未知', PARTIAL: '部分来源已读取',
  CONFLICT: '来源冲突', UNCONFIRMED: '未确认', SOURCE_UNAVAILABLE: '来源未提供',
  NOT_AUTHORIZED: '无权查看', CYCLE_UNVERIFIED: '周期未核验', NOT_INTEGRATED: '未接入', UNAVAILABLE: '不可用',
  RESTRICTED: '受限', ENTERPRISE: '企业', ANCESTOR_DEPARTMENT: '祖先部门', DIRECT_DEPARTMENT: '直接部门', USER: '员工',
  ORGANIZATION_COUNTER: '企业原生计数器', GLOBAL_USER_COUNTER: '员工原生计数器'
};
const label = (value: string) => status[value] || value;
const unknown = (value: string | null) => value ?? '未知';
const limit = (layer: BudgetLayer) => layer.limitMode === 'UNLIMITED' ? '不限额（原生返回）' :
  layer.limitMode === 'LIMIT' ? layer.maxBudget !== null && layer.currency === 'CNY' ? `${layer.maxBudget} CNY` : '已设置上限，币种未核验' : '未知';

function LayerCard({ layer }: { layer: BudgetLayer }) {
  if (layer.visibility === 'RESTRICTED') return <Card className="budget-layer" title="上级预算限制">
    <Typography.Paragraph>此层限制适用；当前无权查看明细。</Typography.Paragraph>
  </Card>;
  return <Card className="budget-layer" title={<Space wrap><span>{layer.name}</span><Tag>{label(layer.relation)}</Tag></Space>}>
    <Descriptions column={{ xs: 1, md: 2 }} size="small" items={[
      { key: 'limit', label: '上限', children: limit(layer) },
      { key: 'binding', label: '原生绑定', children: label(layer.bindingStatus) },
      { key: 'spend', label: '已用金额', children: layer.nativeSpend !== null && layer.currency === 'CNY' ? `${layer.nativeSpend} CNY` : layer.spendVisibility === 'RESTRICTED' ? '无权查看' : '未知' },
      { key: 'source', label: '消费来源', children: label(layer.spendSource) },
      { key: 'evidence', label: '来源核验', children: label(layer.evidenceStatus) },
      { key: 'asof', label: '本层读取时间', children: layer.asOf },
      { key: 'start', label: '周期开始', children: unknown(layer.cycle.start) },
      { key: 'end', label: '原生重置时间', children: unknown(layer.budgetResetAt) },
      { key: 'zone', label: '周期时区', children: layer.cycle.timezone },
      { key: 'cycle', label: '周期核验', children: layer.cycle.readiness === 'BOUNDARY_MATCHED' ? '仅重置边界匹配，完整周期未核验' : label(layer.cycle.readiness) },
      { key: 'write', label: '写入同步', children: budgetSyncLabel(layer.sync.writeState) },
      { key: 'cache', label: '执行缓存同步', children: label(layer.sync.cacheState) },
      { key: 'reservation', label: '在途占用', children: '未知' },
      { key: 'available', label: '精确可用余额', children: '未知' }
    ]} />
    {layer.nativeValues && <div className="budget-native-values" aria-label="未核验原生数值">
      <Typography.Text strong>原生数值，币种未核验</Typography.Text>
      <Descriptions size="small" column={1} items={[
        { key: 'raw-limit', label: '原生上限数值', children: layer.limitMode === 'UNLIMITED' ? '不限额（原生返回）' : unknown(layer.nativeValues.maxBudget) },
        { key: 'raw-spend', label: '原生已用数值', children: layer.spendVisibility === 'RESTRICTED' || layer.nativeValues.spendStatus === 'NOT_AUTHORIZED' ? '无权查看' : layer.nativeValues.spend ?? label(layer.nativeValues.spendStatus) }
      ]} />
    </div>}
    {layer.stale && <Alert type="warning" title="原生数据可能属于旧周期，当前消费未确认" />}
    {layer.missingFields.length > 0 && <details><summary>缺失来源与原因</summary><ul>
      {layer.missingFields.map((gap, index) => <li key={index}>{gap.field}：{gap.reason}</li>)}
    </ul></details>}
  </Card>;
}

function BudgetView({ view, retained }: { view: CurrentBudgetView; retained: boolean }) {
  return <section aria-label="逐层预算" className="budget-observation">
    <Card title="当前预算来源" size="small">
      <Descriptions size="small" column={{ xs: 1, md: 2 }} items={[
        { key: 'source', label: '来源', children: 'LiteLLM 原生管理接口' },
        { key: 'asof', label: '读取时间', children: view.asOf },
        { key: 'state', label: '数据状态', children: retained || view.stale ? '可能过期' : label(view.evidenceStatus) },
        { key: 'watermark', label: '采集水位', children: unknown(view.watermark) },
        { key: 'complete', label: '数据完整性', children: label(view.coverage.completeness) },
        { key: 'observed', label: '已读取原生来源的层数', children: `${view.coverage.observedLayers} / ${view.coverage.applicableLayers}` },
        { key: 'blocking', label: '阻断来源', children: view.blockingSourcesStatus === 'NOT_INTEGRATED' ? '未接入，无法确认' : '未知' },
        { key: 'reservation', label: '在途占用', children: '未知' },
        { key: 'available', label: '精确可用余额', children: '未知' }
      ]} />
      <Typography.Paragraph type="secondary">逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。</Typography.Paragraph>
    </Card>
    {view.layers.map((layer, index) => <LayerCard key={index} layer={layer} />)}
  </section>;
}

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
