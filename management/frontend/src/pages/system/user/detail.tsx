import { ArrowLeftOutlined, ReloadOutlined } from '@ant-design/icons';
import { PageContainer, ProDescriptions, ProTable } from '@ant-design/pro-components';
import { history, useLocation, useParams, useSearchParams } from '@umijs/max';
import { Alert, Button, Card, Descriptions, Input, Result, Space, Spin, Tabs, Tag, Typography } from 'antd';
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { getPerson, listDepartments, personHistory, type Audit, type Department, type DeliveryReference, type Page, type Person } from '@/api/enterprise';
import { EnterpriseError, errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { Feedback, roleLabels, statusLabels } from '@/pages/admin/common';
import DeliveryModal from '@/pages/admin/DeliveryModal';
import PersonModal, { type PersonAction } from '@/pages/admin/PersonModal';
import { budgetIdentityKey } from '@/pages/admin/budgets/useBudgetRead';
import PersonAiPanel from './PersonAiPanel';
import PersonUsagePanel from './PersonUsagePanel';
import { canReadNativeLogs } from '@/pages/admin/ai-overview/NativeLogs';
import type { PeopleNavigationState } from './navigation';

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  return <UserDetailContent key={`${generation}:${budgetIdentityKey(identity)}:${id}`} />;
}

function UserDetailContent() {
  const { id } = useParams<{ id: string }>();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const identity = useEnterpriseStore(state => state.identity);
  const canWrite = identity?.role === 'ENTERPRISE_ADMIN';
  const [person, setPerson] = useState<Person>();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const [status, setStatus] = useState<number>();
  const [nonce, setNonce] = useState(0);
  const [action, setAction] = useState<PersonAction>();
  const [delivery, setDelivery] = useState<DeliveryReference>();
  const completedActionFocus = useRef<{ personId: string; buttonId: string } | undefined>(undefined);
  const tab = params.get('tab') || 'basic';
  const refresh = useCallback(() => setNonce(value => value + 1), []);
  const closeDelivery = useCallback(() => setDelivery(undefined), []);
  const startLoad = useEffectEvent(() => { setLoading(true); setPerson(undefined); setError(undefined); });
  const clearPersonDraft = useEffectEvent(() => { setDelivery(undefined); setAction(undefined); });
  useEffect(() => {
    if (!id) return undefined;
    void nonce;
    // oxlint-disable-next-line react/set-state-in-effect -- Clear the previous person's payload before reading a different authorized object.
    let alive = true; startLoad();
    void Promise.all([getPerson(id), listDepartments()]).then(([value, list]) => { if (alive) { setPerson(value); setDepartments(list.items); setStatus(undefined); } }).catch(failure => { if (alive) { setError(errorText(failure)); setStatus(failure instanceof EnterpriseError ? failure.status : undefined); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  // oxlint-disable-next-line react/exhaustive-effect-dependencies -- nonce is the explicit user refresh trigger.
  }, [id, nonce]);
  // oxlint-disable-next-line react/set-state-in-effect -- A different person must never retain a previous person's credential dialog or edit draft.
  useEffect(() => { if (id) clearPersonDraft(); }, [id]);
  useEffect(() => {
    const target = completedActionFocus.current;
    if (!target) return;
    if (target.personId !== id) { completedActionFocus.current = undefined; return; }
    if (loading || (person && delivery)) return;
    // A successful write refreshes and unmounts the old detail tree; focus its new action button after the real read.
    const button = document.getElementById(target.buttonId) as HTMLButtonElement | null;
    const fallback = document.getElementById('enterprise-person-back');
    if (button && !button.disabled && button.getClientRects().length) button.focus({ preventScroll: true });
    else fallback?.focus({ preventScroll: true });
    completedActionFocus.current = undefined;
  }, [id, loading, person, delivery]);
  const listParams = new URLSearchParams(params); listParams.delete('tab');
  listParams.delete('returnPath');
  const back = () => history.push(`/system/user${listParams.toString() ? `?${listParams}` : ''}`, location.state as PeopleNavigationState | null);
  if (loading) return <div className="enterprise-loading"><Spin /></div>;
  if (!person) return <Result status={status === 403 ? '403' : status === 404 ? '404' : 'error'} title={status === 404 ? '人员不存在或不在当前管理范围' : status === 403 ? '没有权限查看此人员' : '读取人员失败'} subTitle={error} extra={<Space><Button id="enterprise-person-back" onClick={back}>返回人员列表</Button><Button onClick={refresh}>重新读取</Button>
    {status === 404 && id && canReadNativeLogs(identity) && <Button onClick={() => history.push(`/admin/native-logs?employeeId=${encodeURIComponent(id)}`)}>查询此人员的受权历史日志</Button>}</Space>} />;
  const details = <>
    <ProDescriptions<Person> bordered column={{ xs: 1, sm: 2 }} dataSource={person} columns={[
      { title: '登录账号（不可变）', dataIndex: 'login' }, { title: '姓名', dataIndex: 'name' },
      { title: '主部门', dataIndex: 'departmentName', render: (_, row) => row.departmentName ? `${row.departmentName}${row.departmentCode ? ` (${row.departmentCode})` : ''}` : '暂未分配' },
      { title: '工号', dataIndex: 'jobNumber', render: (_, row) => row.jobNumber || '未填写' },
      { title: '邮箱', dataIndex: 'email', render: (_, row) => row.email || '未填写' },
      { title: '手机号码', dataIndex: 'phoneNumber' }, { title: '性别', dataIndex: 'gender', render: (_, row) => ({ '0': '男', '1': '女', '2': '未知' }[row.gender || '2']) },
      { title: '岗位', dataIndex: 'posts', render: (_, row) => row.posts.map(post => post.postName).join(', ') || '未分配' }, { title: '备注', dataIndex: 'remark' },
      { title: '账号状态', dataIndex: 'state', render: (_, row) => statusLabels[row.state] },
      { title: '版本', dataIndex: 'version' }, { title: '更新时间', dataIndex: 'updatedAt', render: (_, row) => new Date(row.updatedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) }
    ]} />
    {canWrite && <Space wrap style={{ marginTop: 16 }}><Button id="enterprise-person-action-BASIC" onClick={() => setAction('BASIC')}>编辑基础资料</Button><Button id="enterprise-person-action-CREDENTIAL" onClick={() => setAction('CREDENTIAL')} disabled={person.state === 'DISABLED' || person.id === identity?.id} title={person.id === identity?.id ? '请另一位企业管理员协助；全部管理员失联使用既定本机恢复流程' : person.state === 'DISABLED' ? '请先独立重新启用，恢复凭据不作为启用途径' : undefined}>{person.state === 'PENDING' ? '生成新密码' : '生成重置码'}</Button>{person.state === 'DISABLED' ? <Button id="enterprise-person-action-STATUS" onClick={() => setAction('ENABLE')}>独立重新启用</Button> : <Button id="enterprise-person-action-STATUS" danger disabled={person.lastAvailableEnterpriseAdmin} title={person.lastAvailableEnterpriseAdmin ? '最后一位可用企业管理员不能禁用' : undefined} onClick={() => setAction('DISABLE')}>禁用账号</Button>}</Space>}
  </>;
  const scope = <>
    <Descriptions bordered column={1} items={[{ key: 'role', label: '角色', children: roleLabels[person.role] }, { key: 'scope', label: '独立管理范围', children: person.role === 'ENTERPRISE_ADMIN' ? '全企业' : person.role === 'EMPLOYEE' ? '无管理权限' : person.managementScopes.map(item => <div key={item.departmentId}>{departments.find(dept => dept.id === item.departmentId)?.name || '获准部门'} · {item.includeChildren ? '包含下级' : '仅本部门'}</div>) }]} />
    <Alert type="info" title="管理范围与主部门独立" description="调岗不自动修改管理范围；历史数据保留发生时的部门和祖先快照。" style={{ marginTop: 16 }} />
    {canWrite && <Button id="enterprise-person-action-ROLE" onClick={() => setAction('ROLE')} style={{ marginTop: 16 }}>编辑角色与管理范围</Button>}
  </>;
  const personUnavailable = (code: 403 | 404) => {
    setPerson(undefined); setDelivery(undefined); setAction(undefined); setStatus(code);
    setError(code === 404 ? '人员不存在或已移出管理范围，请重新读取' : '人员查看权限已失效，请重新读取');
  };
  const items = [
    { key: 'basic', label: '基础资料', children: details }, { key: 'scope', label: '角色与管理范围', children: scope },
    { key: 'models', label: '有效模型与预算', children: <PersonAiPanel personId={person.id} onUnavailable={personUnavailable} /> },
    { key: 'usage', label: '模型使用统计', children: <PersonUsagePanel personId={person.id} onUnavailable={personUnavailable} /> },
    ...(canWrite ? [{ key: 'audit', label: '管理操作历史', children: <AuditPanel id={person.id} nonce={nonce} /> }] : [])
  ];
  const allowedTab = items.some(item => item.key === tab) ? tab : 'basic';
  return <PageContainer className="user-detail-page" title={`${person.name} · ${person.login}`} tags={<Tag>{statusLabels[person.state]}</Tag>} extra={<Space><Typography.Text type="secondary">版本 {person.version}</Typography.Text><Button id="enterprise-person-back" icon={<ArrowLeftOutlined />} onClick={back}>返回列表</Button><Button icon={<ReloadOutlined />} onClick={refresh}>刷新</Button></Space>}>
    {person.lastAvailableEnterpriseAdmin && canWrite && <Alert type="warning" title="这是最后一位可用企业管理员" description="不能禁用或降级。建议创建第二位企业管理员。" />}
    <Card><Tabs activeKey={allowedTab} destroyOnHidden items={items} onChange={value => { const next = new URLSearchParams(params); next.set('tab', value); setParams(next, { state: location.state }); }} /></Card>
    <PersonModal action={action} person={person} departments={departments} onClose={() => setAction(undefined)} onSuccess={result => {
      if (action) completedActionFocus.current = { personId: person.id, buttonId: `enterprise-person-action-${action === 'DISABLE' || action === 'ENABLE' ? 'STATUS' : action}` };
      refresh(); if ('deliveryId' in result) setDelivery(result as DeliveryReference);
    }} />
    <DeliveryModal reference={delivery} onClose={closeDelivery} />
  </PageContainer>;
}

function AuditPanel({ id, nonce }: { id: string; nonce: number }) {
  const [data, setData] = useState<Page<Audit>>();
  const [page, setPage] = useState(1);
  const [action, setAction] = useState('');
  const [result, setResult] = useState('');
  const [filter, setFilter] = useState({ action: '', result: '' });
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(true);
  const startLoad = useEffectEvent(() => setLoading(true));
  useEffect(() => {
    void nonce;
    // oxlint-disable-next-line react/set-state-in-effect -- Loading state follows the external audit request.
    let alive = true; startLoad();
    void personHistory(id, { page, pageSize: 20, action: filter.action || undefined, result: filter.result || undefined }).then(value => { if (alive) { setData(value); setError(undefined); } }).catch(failure => { if (alive) { setData(undefined); setError(errorText(failure)); } }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  // oxlint-disable-next-line react/exhaustive-effect-dependencies -- nonce refreshes history after a committed operation.
  }, [id, page, filter, nonce]);
  return <><Space wrap style={{ marginBottom: 12 }}><Input placeholder="按动作过滤" aria-label="动作过滤" value={action} onChange={event => setAction(event.target.value)} /><Input placeholder="按结果过滤" aria-label="结果过滤" value={result} onChange={event => setResult(event.target.value)} /><Button onClick={() => { setPage(1); setFilter({ action: action.trim(), result: result.trim() }); }}>查询</Button></Space><Feedback error={error} /><ProTable<Audit> rowKey="id" search={false} options={false} toolbar={{ title: '管理操作历史' }} loading={loading} dataSource={data?.items || []} scroll={{ x: 1000 }} pagination={{ current: page, pageSize: 20, total: data?.total, onChange: setPage }} columns={[
    { title: '时间 ↓', dataIndex: 'createdAt', render: (_, row) => new Date(row.createdAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) }, { title: '操作者', dataIndex: 'actorLogin' }, { title: '动作', dataIndex: 'action' },
    { title: '脱敏前后值', render: (_, row) => <div><pre style={{ maxWidth: 280, whiteSpace: 'pre-wrap' }}>{JSON.stringify(row.before, null, 2)}</pre><pre style={{ maxWidth: 280, whiteSpace: 'pre-wrap' }}>{JSON.stringify(row.after, null, 2)}</pre></div> },
    { title: '原因', dataIndex: 'reason' }, { title: '结果', dataIndex: 'result' }, { title: '事件号', dataIndex: 'id' }
  ]} locale={{ emptyText: '没有匹配的管理操作历史' }} /></>;
}
