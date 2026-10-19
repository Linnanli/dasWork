import { history, useLocation } from '@umijs/max';
import { Alert, Button, Card, Descriptions, Empty, Result, Select, Space, Spin, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import { getNativeSubject, listNativeSubjects } from '@/api/enterprise/nativeSubjects';
import { nativeSubjectResultReference, nativeSubjectUuid } from '@/api/enterprise/nativeSubjectTypes';
import type { NativeSubject, NativeSubjectAction, NativeSubjectMapping, NativeSubjectReceipt, NativeSubjectView } from '@/api/enterprise/nativeSubjectTypes';
import { EnterpriseError } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from '../ai-catalog/access';
import { useAiRead } from '../ai-catalog/useAiRead';
import SubjectEditor from './SubjectEditor';
import './subjects.less';

const names: Record<string, string> = {
  ORGANIZATION: '企业', DEPARTMENT: '部门', USER: '员工', PLANNED: '已保存计划', VERIFIED: '初始化关联已核对',
  CREATE_BUDGET: '创建原生 Budget', CREATE_ENTITY: '创建原生主体', CREATE_TEAM: '创建直接部门 Team',
  NOT_STARTED: '尚未发送', SEND_CLAIMED: '已占用一次发送', OBSERVED: '已核对原结果', UNKNOWN: '结果不明'
};
const label = (value: string) => names[value] ?? value;
type Target = { kind: 'PLAN' } | { kind: NativeSubjectAction; view: NativeSubjectView };

function SubjectDetail({ id, epoch, onAction }: { id: string; epoch: number; onAction: (target: Target) => void }) {
  const detail = useAiRead(`${id}:${epoch}`, async () => {
    try { return await getNativeSubject(id); }
    catch (failure) { if (failure instanceof EnterpriseError && failure.status === 404) return null; throw failure; }
  });
  const view = detail.data;
  const mapping = view?.subject;
  return <section aria-label="当前主体步骤">
    <Card title="当前主体步骤" extra={<Button onClick={() => void detail.refresh()}>刷新当前步骤</Button>}>
      {detail.loading && <Spin aria-label="正在读取主体" />}
      {detail.error && <Alert type="warning" title="主体读取失败" description={view ? `保留上次初始化记录，当前步骤可能已变化；重新读取成功前不能执行动作。${detail.error}` : detail.error} />}
      {view === null && <Empty description="原记录已不可见，旧主体数据已清除" />}
      {view && mapping && <>
        <Alert type="info" title={mapping.state === 'VERIFIED' ? '初始化关联已核对，执行资格仍待核验' : '计划尚未完成初始化关联核对'}
          description="这里显示原初始化意图和步骤记录。当前额度请查看当前预算；缓存生效、有效企业授权和 Key 可用性仍需单独核验。" />
        <Descriptions column={{ xs: 1, md: 2 }} items={[
          { key: 'business', label: '业务主体', children: `${label(mapping.subject)} · ${mapping.subjectId}` },
          { key: 'state', label: '初始化状态', children: label(mapping.state) },
          { key: 'version', label: '主体版本', children: mapping.version },
          { key: 'created', label: '计划创建时间', children: mapping.createdAt },
          { key: 'limit', label: '原初始化上限意图', children: mapping.initialLimit === null ? '不限额意图（明确移除）' : mapping.initialLimit },
          { key: 'currency', label: '声明币种', children: '目标 CNY，原生费用币种未核验' },
          { key: 'reset', label: '原初始化重置时间', children: mapping.initialResetAt },
          { key: 'zone', label: '目标周期时区', children: 'Asia/Shanghai' }
        ]} />
        <Table rowKey="action" size="small" pagination={false} dataSource={view.steps} scroll={{ x: 650 }} columns={[
          { title: '原初始化步骤', dataIndex: 'action', render: label },
          { title: '步骤状态', dataIndex: 'state', render: label },
          { title: '步骤版本', dataIndex: 'version' },
          { title: '占用发送时间', dataIndex: 'claimedAt', render: value => value ?? '尚未占用' },
          { title: '原结果核对时间', dataIndex: 'observedAt', render: value => value ?? '尚未核对' }
        ]} />
        <Space wrap className="subject-actions">
          {mapping.state === 'PLANNED' && view.steps.some(step => step.state === 'NOT_STARTED') &&
            <Button disabled={!!detail.error} onClick={() => onAction({ kind: 'PROVISION', view })}>初始化或推进未发送步骤</Button>}
          {mapping.state === 'PLANNED' && view.steps.some(step => ['SEND_CLAIMED', 'UNKNOWN'].includes(step.state)) &&
            <Button disabled={!!detail.error} onClick={() => onAction({ kind: 'RECONCILE', view })}>只核对原结果</Button>}
          <Button onClick={() => history.push('/admin/budgets')}>查看当前预算</Button>
        </Space>
        <details className="subject-references"><summary>原生关联参考（只读）</summary><Descriptions column={1} size="small" items={[
          { key: 'ref', label: '本地主体记录', children: mapping.id },
          { key: 'native', label: '原生主体', children: mapping.nativeId },
          { key: 'organization', label: '原生 Organization', children: mapping.organizationId },
          { key: 'budget', label: '原生 Budget', children: mapping.budgetId ?? '无独立 Budget 关联' },
          { key: 'team', label: '直接部门 Team', children: mapping.teamId ?? '无直接部门 Team 关联' }
        ]} /></details>
      </>}
    </Card>
  </section>;
}

function SubjectPage() {
  const location = useLocation();
  const rawRef = new URLSearchParams(location.search).get('subjectRef');
  const selected = nativeSubjectUuid(rawRef) ? rawRef.toLowerCase() : undefined;
  const [page, setPage] = useState(1), [subject, setSubject] = useState<NativeSubject>();
  const [epoch, setEpoch] = useState(0), [target, setTarget] = useState<Target>();
  const [notice, setNotice] = useState<string>();
  const list = useAiRead(`native-subjects:${subject ?? ''}:${page}:${epoch}`, () => listNativeSubjects({ page, pageSize: 20, subject }));
  const select = (id: string) => history.replace('/admin/native-subjects?subjectRef=' + encodeURIComponent(id));
  const accepted = (value: NativeSubjectMapping | NativeSubjectReceipt) => {
    const id = nativeSubjectResultReference(value);
    if (!id) return;
    setTarget(undefined); select(id); setEpoch(value => value + 1);
    setNotice('state' in value && value.state === 'ACCEPTED' ? '命令已受理。请查看原主体步骤；受理回执不代表原生执行成功。' : '计划已保存。创建计划尚未执行原生初始化。');
  };
  return <main className="native-subjects-page">
    <Typography.Title level={3}>原生主体初始化</Typography.Title>
    <Typography.Paragraph type="secondary">企业管理员通过业务主体保存计划、明确初始化，再按原编号核对结果。原生关联仅供查看。</Typography.Paragraph>
    <Alert type="info" title="初始化意图与当前预算分别查看" description="金额保持原始十进制字符串；初始计划不能用来调整已有额度。正式企业预算执行仍待授权与运行链验证。" />
    {notice && <Alert type="info" title={notice} closable onClose={() => setNotice(undefined)} />}
    {rawRef && !selected && <Alert type="warning" title="主体记录编号无效，未发起详情查询" />}
    <Card title="已保存的初始化计划" extra={<Button type="primary" onClick={() => setTarget({ kind: 'PLAN' })}>创建初始化计划</Button>}>
      <Space wrap className="subject-filters">
        <Select virtual={false} aria-label="筛选主体类型" value={subject} allowClear placeholder="全部主体类型" style={{ minWidth: 170 }} onChange={value => { setSubject(value); setPage(1); }}
          options={['ORGANIZATION', 'DEPARTMENT', 'USER'].map(value => ({ value, label: label(value) }))} />
        <Button onClick={() => setEpoch(value => value + 1)}>刷新主体列表</Button>
        <Typography.Text type="secondary">前台每 60 秒读取，页面隐藏时暂停。</Typography.Text>
      </Space>
      {list.error && <Alert type="warning" title="计划列表读取失败" description={list.error} />}
      <Table rowKey={row => row.subject.id} loading={list.loading} dataSource={list.data?.items ?? []} scroll={{ x: 650 }}
        pagination={{ current: page, pageSize: 20, showSizeChanger: false, total: list.data?.total ?? 0, onChange: setPage }} columns={[
          { title: '业务主体类型', key: 'type', render: (_, row) => label(row.subject.subject) },
          { title: '业务编号', key: 'business', render: (_, row) => row.subject.subjectId },
          { title: '初始化状态', key: 'state', render: (_, row) => <Tag>{label(row.subject.state)}</Tag> },
          { title: '计划创建时间', key: 'created', render: (_, row) => row.subject.createdAt },
          { title: '操作', key: 'action', render: (_, row) => <Button onClick={() => select(row.subject.id)}>查看主体步骤</Button> }
        ]} />
    </Card>
    {selected && <SubjectDetail key={selected} id={selected} epoch={epoch} onAction={setTarget} />}
    {target && <SubjectEditor target={target} onClose={() => setTarget(undefined)} onAccepted={accepted} onLocated={id => {
      setTarget(undefined); select(id); setEpoch(value => value + 1); setNotice('已定位已有计划。原初始化意图未被更改；额度变更需后续调整工作流。');
    }} />}
  </main>;
}

function AccessBoundary() {
  const [lost, setLost] = useState(false);
  return <AiAccessContext.Provider value={() => setLost(true)}>{lost ? <Result status="403" title="原生主体管理权限已失效" subTitle="旧主体数据和表单已清除。请重新登录或联系企业管理员。" /> : <SubjectPage />}</AiAccessContext.Provider>;
}
export default function NativeSubjectsPage() {
  const identity = useEnterpriseStore(state => state.identity), generation = useEnterpriseStore(state => state.generation);
  if (identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE') return <Result status="403" title="无原生主体管理权限" />;
  return <AccessBoundary key={JSON.stringify([generation, identity.id, identity.version, identity.role, identity.purpose, identity.state])} />;
}
