import { Alert, Button, Card, Form, Input, Result, Select, Space, Tabs, Tag, Typography } from 'antd';
import { useCallback, useState } from 'react';
import type { Draft, PolicyCatalogEntry, PolicyCatalogQuery, Published } from '@/api/enterprise/governanceTypes';
import { getPolicy, getPolicyPublication, listPolicyCatalog } from '@/api/enterprise/governance';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from '../ai-catalog/access';
import AiEditorModal from '../ai-catalog/AiEditorModal';
import AiTable from '../ai-catalog/AiTable';
import { useAiRead } from '../ai-catalog/useAiRead';
import { actionLabels, isDraft, scopeText } from './language';
import LoadReports from './LoadReports';
import PolicyEditor from './PolicyEditor';
import PolicyHistory from './PolicyHistory';
const statuses = {
  DRAFT: '草稿',
  PUBLISHED: '已发布',
  SUPERSEDED: '已替代',
  CURRENT: '当前发布与草稿',
  ALL: '全部（含已替代）'
};
interface Selection {
  row: PolicyCatalogEntry;
  mode: 'edit' | 'history';
}
function SelectedPolicy({
  selection,
  onClose,
  onSaved,
  onCopied
}: {
  selection: Selection;
  onClose: () => void;
  onSaved: () => void;
  onCopied: (draft: Draft) => void;
}) {
  const { row, mode } = selection;
  const read = useAiRead(`governance-selected:${row.policyId}:${row.revision}:${mode}`, async () => {
    const draft = await getPolicy(row.policyId);
    if (!isDraft(draft, row.policyId)) throw new Error('当前草稿结构不受支持，请核对策略合同');
    let publication: Published | undefined;
    if (mode === 'history' && row.revision) {
      publication = await getPolicyPublication(row.policyId, row.revision);
      if (publication.policyId !== row.policyId || publication.revision !== row.revision)
        throw new Error('发布版本读取结果不匹配，请重新核对');
    }
    return { draft, publication };
  });
  if (!read.data)
    return (
      <AiEditorModal title="读取选定策略" onClose={onClose} dirty={false}>
        {read.error ? <Alert type="error" title={read.error} /> : <Typography.Text>正在读取当前版本…</Typography.Text>}
        <Button onClick={() => void read.refresh()}>重新读取策略</Button>
      </AiEditorModal>
    );
  return mode === 'edit' ? (
    <PolicyEditor draft={read.data.draft} onClose={onClose} onSaved={onSaved} />
  ) : (
    <PolicyHistory
      draft={read.data.draft}
      initialPublished={read.data.publication}
      onClose={onClose}
      onCopied={onCopied}
    />
  );
}
function Policies() {
  const [form] = Form.useForm<Omit<PolicyCatalogQuery, 'page' | 'pageSize'>>();
  const [query, setQuery] = useState<PolicyCatalogQuery>({
    page: 1,
    pageSize: 20,
    status: 'CURRENT'
  });
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<Draft>();
  const [selection, setSelection] = useState<Selection>();
  const scopeType = Form.useWatch('scopeType', form);
  const read = useAiRead(`governance-catalog:${JSON.stringify(query)}`, () => listPolicyCatalog(query));
  const close = () => {
    setSelection(undefined);
    setCopied(undefined);
    setCreating(false);
  };
  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="middle">
      <Alert
        type="info"
        title="草稿与服务器发布版本分开管理"
        description="默认展示当前发布版本和未发布草稿。搜索与筛选覆盖全部记录，历史名称和范围按原发布版本展示。模板筛选待完整模板接入；客户端实际加载情况请查看“客户端加载状态”。"
      />
      <Form
        form={form}
        layout="inline"
        initialValues={{ status: 'CURRENT' }}
        onFinish={values =>
          setQuery({
            ...values,
            search: values.search?.trim() || undefined,
            scopeId: values.scopeType ? values.scopeId?.trim() || undefined : undefined,
            page: 1,
            pageSize: query.pageSize
          })
        }
      >
        <Form.Item name="search" label="名称或版本">
          <Input allowClear maxLength={100} placeholder="名称包含或版本精确匹配" />
        </Form.Item>
        <Form.Item name="scopeType" label="范围类型">
          <Select
            allowClear
            virtual={false}
            style={{ width: 150 }}
            options={[
              { value: 'ENTERPRISE', label: '企业' },
              { value: 'DEPARTMENT', label: '部门（含下级）' },
              { value: 'USER', label: '用户' }
            ]}
            onChange={() => form.setFieldValue('scopeId', undefined)}
          />
        </Form.Item>
        <Form.Item
          name="scopeId"
          label="范围编号"
          rules={[{ pattern: /^[1-9][0-9]{0,18}$/, message: '请输入正整数文本编号' }]}
        >
          <Input
            allowClear
            disabled={!scopeType}
            maxLength={19}
            placeholder={scopeType === 'ENTERPRISE' ? '企业编号 1' : '精确范围编号'}
          />
        </Form.Item>
        <Form.Item name="status" label="发布状态">
          <Select
            virtual={false}
            style={{ width: 190 }}
            options={Object.entries(statuses).map(([value, label]) => ({ value, label }))}
          />
        </Form.Item>
        <Form.Item>
          <Space>
            <Button htmlType="submit" type="primary">
              查询策略
            </Button>
            <Button
              onClick={() => {
                form.resetFields();
                setQuery({ page: 1, pageSize: query.pageSize, status: 'CURRENT' });
              }}
            >
              重置条件
            </Button>
          </Space>
        </Form.Item>
      </Form>
      <Space wrap>
        <Button type="primary" onClick={() => setCreating(true)}>
          新建治理策略
        </Button>
        <Button onClick={() => void read.refresh()}>刷新策略列表</Button>
      </Space>
      {read.error && <Alert type="error" title={read.error} />}
      <AiTable<PolicyCatalogEntry>
        data={read.data}
        rowKey={item => `${item.policyId}:${item.status}:${item.revision ?? item.draftVersion}`}
        page={query.page}
        pageSize={query.pageSize}
        loading={read.loading}
        onPage={(page, pageSize) => setQuery({ ...query, page, pageSize: pageSize as 20 | 50 | 100 })}
        columns={[
          { title: '策略名称', dataIndex: 'name' },
          { title: '状态', render: (_, item) => <Tag>{statuses[item.status]}</Tag> },
          { title: '适用主体', render: (_, item) => scopeText(item.scope) },
          {
            title: '动作 / 能力',
            render: (_, item) => item.scope.actions.map(action => actionLabels[action] ?? action).join('、')
          },
          { title: '草稿版本', dataIndex: 'draftVersion' },
          { title: '发布版本', render: (_, item) => item.revision ?? '尚未发布' },
          { title: '更新时间', dataIndex: 'updatedAt' },
          { title: '发布时间', render: (_, item) => item.publishedAt ?? '尚未发布' },
          {
            title: '操作',
            render: (_, item) => (
              <Space wrap>
                {item.status !== 'SUPERSEDED' && (
                  <Button onClick={() => setSelection({ row: item, mode: 'edit' })}>编辑草稿</Button>
                )}
                <Button onClick={() => setSelection({ row: item, mode: 'history' })}>
                  {item.revision ? '查看发布版本' : '发布历史'}
                </Button>
              </Space>
            )
          }
        ]}
      />
      {(creating || copied) && <PolicyEditor draft={copied} onClose={close} onSaved={() => void read.refresh()} />}
      {selection && (
        <SelectedPolicy
          key={`${selection.row.policyId}:${selection.row.revision}:${selection.mode}`}
          selection={selection}
          onClose={close}
          onSaved={() => void read.refresh()}
          onCopied={draft => {
            setSelection(undefined);
            setCopied(draft);
            void read.refresh();
          }}
        />
      )}
    </Space>
  );
}
function GovernanceContent() {
  const [accessLost, setAccessLost] = useState(false);
  const [tab, setTab] = useState('policies');
  const invalidate = useCallback(() => setAccessLost(true), []);
  if (accessLost) return <Result status="403" title="治理管理权限已变化" subTitle="请重新确认当前登录身份后再进入。" />;
  return (
    <AiAccessContext value={invalidate}>
      <Card>
        <Typography.Title level={3}>安全治理策略</Typography.Title>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          destroyOnHidden
          items={[
            { key: 'policies', label: '策略与草稿', children: <Policies /> },
            { key: 'loads', label: '客户端加载状态', children: <LoadReports /> }
          ]}
        />
      </Card>
    </AiAccessContext>
  );
}
export default function GovernancePage() {
  const generation = useEnterpriseStore(state => state.generation);
  const identity = useEnterpriseStore(state => state.identity);
  if (identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE')
    return <Result status="403" title="仅当前有效企业管理员可管理治理策略" />;
  return <GovernanceContent key={generation} />;
}
