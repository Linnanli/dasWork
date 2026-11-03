import { history, useLocation } from '@umijs/max';
import {
  Alert,
  Button,
  Card,
  Descriptions,
  Form,
  Input,
  Result,
  Select,
  Space,
  Tabs,
  TreeSelect,
  Typography
} from 'antd';
import { useState } from 'react';
import type {
  AiAccepted,
  AiCapabilities,
  GrantView,
  ModelView,
  ProviderState,
  ProviderView,
  SubjectType
} from '@/api/enterprise/aiTypes';
import { listDepartments, listPeople, type Department } from '@/api/enterprise';
import {
  getAiCapabilities,
  getAiDefaultModel,
  getAiGrant,
  getAiIntegrationStatus,
  getAiNativeRevision,
  listAiModels,
  listAiProviders
} from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { getSessionKeySync } from '@/api/enterprise/sessionKeySync';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext, denied } from './access';
import AiTable from './AiTable';
import DefaultEditor from './DefaultEditor';
import GrantEditor from './GrantEditor';
import { joinedReasons, providerStates, reasonText } from './labels';
import ModelDetail from './ModelDetail';
import ModelEditor, { type ModelEditMode } from './ModelEditor';
import NativeFleetStatus from './NativeFleetStatus';
import NativePermissionSyncStatus from './NativePermissionSyncStatus';
import OperationDetail from './OperationDetail';
import ProviderDetail from './ProviderDetail';
import ProviderEditor, { type ProviderEditMode } from './ProviderEditor';
import SessionKeySyncStatus from './SessionKeySyncStatus';
import { useAiRead } from './useAiRead';
import './models.less';

const routeKeys = [
  'tab',
  'modelId',
  'providerId',
  'operationId',
  'subjectType',
  'subjectId',
  'search',
  'state',
  'protocolProfileId',
  'enabled',
  'checkStatus',
  'page',
  'pageSize'
];
function ModelProviderCell({ model }: { model: ModelView }) {
  const revision = model.active?.revision ?? model.candidate?.revision;
  const observed = useAiRead(`list-provider:${model.id}:${revision ?? ''}`, async () =>
    revision ? getAiNativeRevision(model.id, revision) : undefined
  );
  return <span>{observed.error ? '暂不可读取' : (observed.data?.providerId ?? '尚无映射')}</span>;
}
function GrantPanel({
  subjectType,
  subjectId,
  departments,
  refreshVersion,
  navigate
}: {
  subjectType: SubjectType;
  subjectId?: string;
  departments: Department[];
  refreshVersion: number;
  navigate: (values: Record<string, string | undefined>) => void;
}) {
  const [editing, setEditing] = useState<GrantView>();
  const [readVersion, setReadVersion] = useState(0);
  const refresh = () => setReadVersion(value => value + 1);
  const [search, setSearch] = useState('');
  const [peoplePage, setPeoplePage] = useState(1);
  const people = useAiRead(
    `grant-people:${subjectType}:${search}:${peoplePage}:${refreshVersion}:${readVersion}`,
    async () => (subjectType === 'USER' ? listPeople({ search, page: peoplePage, pageSize: 20 }) : undefined)
  );
  const grant = useAiRead(`grant:${subjectType}:${subjectId ?? ''}:${refreshVersion}:${readVersion}`, async () => {
    if (!subjectId) return undefined;
    const value = await getAiGrant(subjectType, subjectId);
    const session = await getSessionKeySync(subjectType, subjectId).then(
      data => ({ data, error: undefined }),
      failure => {
        if (denied(failure)) throw failure;
        return { data: undefined, error: errorText(failure) };
      }
    );
    return { value, sessionSync: session.data, sessionError: session.error };
  });
  const value = grant.error ? undefined : grant.data?.value;
  const subjectLabel =
    subjectType === 'ENTERPRISE'
      ? '企业'
      : subjectType === 'DEPARTMENT'
        ? (departments.find(item => item.id === subjectId)?.name ?? `部门 ${subjectId ?? ''}`)
        : (people.data?.items.find(item => item.id === subjectId)?.name ?? `用户 ${subjectId ?? ''}`);
  return (
    <Card title="模型授权">
      <Space wrap style={{ marginBottom: 16 }}>
        <Select
          virtual={false}
          aria-label="授权主体类型"
          value={subjectType}
          style={{ width: 150 }}
          options={[
            { value: 'ENTERPRISE', label: '企业' },
            { value: 'DEPARTMENT', label: '部门' },
            { value: 'USER', label: '用户' }
          ]}
          onChange={type => {
            setEditing(undefined);
            navigate({ subjectType: type, subjectId: type === 'ENTERPRISE' ? '1' : undefined });
          }}
        />
        {subjectType === 'DEPARTMENT' && (
          <TreeSelect
            aria-label="授权部门"
            style={{ minWidth: 240 }}
            value={subjectId}
            treeDataSimpleMode
            showSearch
            treeNodeFilterProp="title"
            placeholder="选择现有部门"
            treeData={departments.map(item => ({
              id: item.id,
              pId: item.parentId ?? undefined,
              value: item.id,
              title: item.name
            }))}
            onChange={id => {
              setEditing(undefined);
              navigate({ subjectId: id });
            }}
          />
        )}
        {subjectType === 'USER' && (
          <>
            <Select
              virtual={false}
              aria-label="授权用户"
              style={{ minWidth: 260 }}
              value={subjectId}
              showSearch
              filterOption={false}
              onSearch={value => {
                setSearch(value.trim().slice(0, 128));
                setPeoplePage(1);
              }}
              placeholder="搜索并选择现有人员"
              options={(people.data?.items ?? []).map(item => ({
                value: item.id,
                label: `${item.name} · ${item.login} · ${item.departmentName}`
              }))}
              onChange={id => {
                setEditing(undefined);
                navigate({ subjectId: id });
              }}
            />
            <Button disabled={peoplePage <= 1} onClick={() => setPeoplePage(value => value - 1)}>
              人员上一页
            </Button>
            <Button disabled={(people.data?.items.length ?? 0) < 20} onClick={() => setPeoplePage(value => value + 1)}>
              人员下一页
            </Button>
          </>
        )}
      </Space>
      {!subjectId && <Alert type="info" title="请先选择授权主体" />}
      {grant.error && (
        <Alert type="error" title={grant.error} description="当前授权及会话同步结果尚未确认，请重新读取后核对。" />
      )}
      {value && (
        <>
          <Descriptions
            bordered
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              { key: 'subject', label: '主体', children: `${subjectLabel} · ${value.subjectId}` },
              { key: 'version', label: '授权版本', children: value.version },
              { key: 'mode', label: '允许方式', children: value.allowMode === 'INHERIT' ? '继承上层' : '显式允许' },
              { key: 'effective', label: '有效模型数量', children: value.effectiveModelIds.length },
              { key: 'epoch', label: 'policyEpoch', children: value.policyEpoch },
              { key: 'organization', label: '组织版本', children: value.organizationVersion },
              { key: 'allow', label: '显式允许集合', children: value.allowModelIds.join('、') || '空集' },
              { key: 'deny', label: '显式拒绝集合', children: value.denyModelIds.join('、') || '空集' },
              { key: 'models', label: '有效模型集合', children: value.effectiveModelIds.join('、') || '空集' },
              {
                key: 'ancestors',
                label: '上层限制及版本',
                children:
                  value.ancestors.map(item => `${item.subjectType}/${item.subjectId} v${item.version}`).join('；') ||
                  '企业外层'
              }
            ]}
          />
          <Button style={{ marginTop: 16 }} onClick={() => setEditing(value)}>
            编辑授权
          </Button>
        </>
      )}
      {subjectId && (
        <SessionKeySyncStatus
          key={`session:${subjectType}:${subjectId}`}
          subjectType={subjectType}
          subjectId={subjectId}
          value={value ? grant.data?.sessionSync : undefined}
          readError={value ? grant.data?.sessionError : undefined}
          loading={grant.loading}
          onRefresh={refresh}
        />
      )}
      {value && (
        <>
          <NativePermissionSyncStatus
            key={`${subjectType}:${subjectId}`}
            subjectType={subjectType}
            subjectId={value.subjectId}
            grantVersion={`${value.version}:${value.policyEpoch}:${value.organizationVersion}`}
          />
          <Typography.Title level={5}>逐模型拒绝及来源</Typography.Title>
          {value.denied.map(item => (
            <Typography.Paragraph key={item.modelId}>
              模型 {item.modelId}：
              {item.reasons
                .map(source => `${reasonText(source.code)} · 来源 ${source.sourceType}/${source.sourceId}`)
                .join('；')}
            </Typography.Paragraph>
          ))}
        </>
      )}
      {editing && (
        <GrantEditor
          grant={editing}
          subjectLabel={subjectLabel}
          onClose={() => setEditing(undefined)}
          onSaved={refresh}
        />
      )}
    </Card>
  );
}
function AiModelsContent() {
  const location = useLocation();
  const parameters = new URLSearchParams(location.search);
  const tab = ['models', 'providers', 'grants', 'fleet'].includes(parameters.get('tab') ?? '')
    ? parameters.get('tab')!
    : 'models';
  const page = Math.min(10000, Math.max(1, Math.floor(Number(parameters.get('page')) || 1)));
  const size = [20, 50, 100].includes(Number(parameters.get('pageSize')))
    ? (Number(parameters.get('pageSize')) as 20 | 50 | 100)
    : 20;
  const search = (parameters.get('search') ?? '').trim().slice(0, 128);
  const modelId = parameters.get('modelId') ?? undefined;
  const providerId = parameters.get('providerId') ?? undefined;
  const operationId = parameters.get('operationId') ?? undefined;
  const subjectType = (
    ['ENTERPRISE', 'DEPARTMENT', 'USER'].includes(parameters.get('subjectType') ?? '')
      ? parameters.get('subjectType')
      : 'ENTERPRISE'
  ) as SubjectType;
  const subjectId = subjectType === 'ENTERPRISE' ? '1' : (parameters.get('subjectId') ?? undefined);
  const [providerEdit, setProviderEditState] = useState<{
    routeKey: string;
    mode: ProviderEditMode;
    provider?: ProviderView;
  }>();
  const [modelEdit, setModelEditState] = useState<{
    routeKey: string;
    mode: ModelEditMode;
    model?: ModelView;
  }>();
  const [defaultEdit, setDefaultEditState] = useState<string>();
  const setProviderEdit = (value?: { mode: ProviderEditMode; provider?: ProviderView }) =>
    setProviderEditState(value ? { ...value, routeKey: location.key } : undefined);
  const setModelEdit = (value?: { mode: ModelEditMode; model?: ModelView }) =>
    setModelEditState(value ? { ...value, routeKey: location.key } : undefined);
  const setDefaultEdit = (open: boolean) => setDefaultEditState(open ? location.key : undefined);
  const [detailGeneration, setDetailGeneration] = useState(0);
  const [filterForm] = Form.useForm<{ search: string }>();
  const header = useAiRead('ai-header', async () => {
    const [capabilities, integration, organization, defaultModel] = await Promise.all([
      getAiCapabilities(),
      getAiIntegrationStatus(),
      listDepartments(),
      getAiDefaultModel()
    ]);
    return { capabilities, integration, departments: organization.items, defaultModel };
  });
  const state = parameters.get('state') as ProviderState | undefined;
  const protocolProfileId = parameters.get('protocolProfileId') ?? undefined;
  const enabled =
    parameters.get('enabled') === 'true' ? true : parameters.get('enabled') === 'false' ? false : undefined;
  const checkStatus = parameters.get('checkStatus') ?? undefined;
  const providers = useAiRead(`providers:${location.search}`, async () =>
    tab === 'providers' && !providerId && !operationId
      ? listAiProviders({ page, pageSize: size, search, state: state || undefined, protocolProfileId })
      : undefined
  );
  const models = useAiRead(`models:${location.search}`, async () =>
    tab === 'models' && !modelId && !operationId
      ? listAiModels({
          page,
          pageSize: size,
          search,
          providerId,
          enabled,
          checkStatus,
          sort: 'displayName',
          order: 'asc'
        })
      : undefined
  );
  const providerOptions = useAiRead('model-provider-filter', () => listAiProviders({ page: 1, pageSize: 100 }));
  const [providerFilterSearch, setProviderFilterSearch] = useState('');
  const providerSearchOptions = useAiRead('model-provider-filter:' + providerFilterSearch, () =>
    listAiProviders({ search: providerFilterSearch, pageSize: 100 })
  );
  const navigate = (values: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    for (const key of routeKeys) {
      const value = parameters.get(key);
      if (value) next.set(key, value);
    }
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined || value === '') next.delete(key);
      else next.set(key, value);
    }
    history.push('/admin/models?' + next.toString());
  };
  const refresh = async () => {
    setDetailGeneration(value => value + 1);
    await Promise.all([header.refresh(), models.refresh(), providers.refresh()]);
  };
  const accepted = (value: AiAccepted) => navigate({ operationId: value.operationId });
  const capabilities = header.data?.capabilities;
  const unavailable = !capabilities;
  const modelAction = (mode: ModelEditMode, model: ModelView) => setModelEdit({ mode, model });
  const onPage = (value: number, pageSize: number) =>
    navigate({ page: String(pageSize === size ? value : 1), pageSize: String(pageSize) });
  return (
    <main className="ai-models-page" tabIndex={-1}>
      <Card title="模型与 Provider" extra={<Button onClick={() => void refresh()}>重新读取</Button>}>
        {header.error && <Alert type="error" title={header.error} />}
        {header.data && (
          <>
            <Typography.Paragraph>
              当前企业：{header.data.departments.find(item => item.isRoot)?.name ?? '当前企业'} · 网关状态：
              {reasonText(header.data.integration.state)} · 截至 {header.data.integration.asOf}
            </Typography.Paragraph>
            <Alert
              type="info"
              title="当前可管理配置草稿和持久凭据"
              description={joinedReasons(header.data.capabilities.readiness.blockedReasons)}
            />
            <Typography.Paragraph style={{ marginTop: 8 }}>
              企业默认：{header.data.defaultModel.modelId ?? '无'} · 待核对操作{' '}
              {header.data.integration.unresolvedOperations} 个。读取和轮询不会延长空闲会话。
            </Typography.Paragraph>
          </>
        )}
      </Card>
      {operationId ? (
        <OperationDetail
          key={operationId}
          operationId={operationId}
          onBack={() => navigate({ operationId: undefined })}
          onChanged={refresh}
        />
      ) : capabilities && tab === 'providers' && providerId ? (
        <ProviderDetail
          key={`${providerId}:${detailGeneration}`}
          providerId={providerId}
          capabilities={capabilities}
          onBack={() => navigate({ providerId: undefined })}
          onEdit={(mode, provider) => setProviderEdit({ mode, provider })}
          onOperation={id => navigate({ operationId: id })}
        />
      ) : capabilities && tab === 'models' && modelId ? (
        <ModelDetail
          key={`${modelId}:${subjectType}:${subjectId}:${detailGeneration}`}
          modelId={modelId}
          capabilities={capabilities}
          subjectType={subjectType}
          subjectId={subjectId}
          onBack={() => navigate({ modelId: undefined })}
          onEdit={modelAction}
          onOperation={id => navigate({ operationId: id })}
        />
      ) : (
        <Card>
          <Tabs
            activeKey={tab}
            onChange={value => {
              filterForm.resetFields();
              navigate({
                tab: value,
                page: '1',
                modelId: undefined,
                providerId: undefined,
                state: undefined,
                search: undefined,
                enabled: undefined,
                checkStatus: undefined,
                protocolProfileId: undefined
              });
            }}
            items={[
              { key: 'models', label: '模型目录' },
              { key: 'providers', label: 'Provider' },
              { key: 'grants', label: '授权' },
              { key: 'fleet', label: '实例盘点' }
            ]}
          />
          {(tab === 'models' || tab === 'providers') && (
            <>
              <Form
                key={tab + search}
                form={filterForm}
                layout="inline"
                initialValues={{ search }}
                onFinish={values => navigate({ search: values.search.trim(), page: '1' })}
              >
                <Form.Item name="search" label="名称 / ID" rules={[{ max: 128 }]}>
                  <Input maxLength={128} placeholder="输入后按 Enter 或查询" />
                </Form.Item>
                <Form.Item>
                  <Button htmlType="submit">查询</Button>
                </Form.Item>
                <Button
                  onClick={() => {
                    filterForm.resetFields();
                    navigate({
                      search: undefined,
                      state: undefined,
                      protocolProfileId: undefined,
                      enabled: undefined,
                      providerId: undefined,
                      checkStatus: undefined,
                      page: '1'
                    });
                  }}
                >
                  重置筛选
                </Button>
              </Form>
              <Space wrap style={{ marginBlock: 16 }}>
                {tab === 'providers' ? (
                  <>
                    <Select
                      virtual={false}
                      aria-label="Provider 状态筛选"
                      placeholder="全部状态"
                      allowClear
                      value={state || undefined}
                      style={{ width: 150 }}
                      options={Object.entries(providerStates).map(([value, label]) => ({ value, label }))}
                      onChange={value => navigate({ state: value, page: '1' })}
                    />
                    <Select
                      virtual={false}
                      aria-label="Provider 协议筛选"
                      placeholder="全部协议"
                      allowClear
                      value={protocolProfileId}
                      style={{ minWidth: 260 }}
                      options={capabilities?.protocolProfiles.map(item => ({ value: item.id, label: item.label }))}
                      onChange={value => navigate({ protocolProfileId: value, page: '1' })}
                    />
                    <Button type="primary" disabled={unavailable} onClick={() => setProviderEdit({ mode: 'CREATE' })}>
                      新建 Provider
                    </Button>
                  </>
                ) : (
                  <>
                    <Select
                      virtual={false}
                      aria-label="模型 Provider 筛选"
                      placeholder="全部 Provider"
                      allowClear
                      showSearch
                      filterOption={false}
                      value={providerId}
                      style={{ minWidth: 220 }}
                      onSearch={value => setProviderFilterSearch(value.trim().slice(0, 128))}
                      options={(providerFilterSearch
                        ? providerSearchOptions.data?.items
                        : providerOptions.data?.items
                      )?.map(item => ({ value: item.id, label: item.name }))}
                      onChange={value => navigate({ providerId: value, page: '1' })}
                    />
                    <Select
                      virtual={false}
                      aria-label="模型启停筛选"
                      placeholder="全部启停"
                      allowClear
                      value={parameters.get('enabled') ?? undefined}
                      style={{ width: 150 }}
                      options={[
                        { value: 'true', label: '已启用' },
                        { value: 'false', label: '未启用' }
                      ]}
                      onChange={value => navigate({ enabled: value, page: '1' })}
                    />
                    <Select
                      virtual={false}
                      aria-label="候选检查状态筛选"
                      placeholder="全部检查状态"
                      allowClear
                      value={checkStatus}
                      style={{ width: 170 }}
                      options={['PASSED', 'FAILED', 'UNKNOWN'].map(value => ({
                        value,
                        label: value === 'PASSED' ? '通过' : value === 'FAILED' ? '失败' : '待核对'
                      }))}
                      onChange={value => navigate({ checkStatus: value, page: '1' })}
                    />
                    <Button type="primary" disabled={unavailable} onClick={() => setModelEdit({ mode: 'CREATE' })}>
                      新增模型
                    </Button>
                    <Button disabled={unavailable} onClick={() => setDefaultEdit(true)}>
                      设置企业默认
                    </Button>
                  </>
                )}
              </Space>
            </>
          )}
          {tab === 'providers' && (
            <>
              {providers.error && <Alert type="error" title={providers.error} />}
              <AiTable
                data={providers.data}
                page={page}
                pageSize={size}
                onPage={onPage}
                rowKey="id"
                loading={providers.loading}
                columns={[
                  {
                    title: 'Provider',
                    key: 'name',
                    render: (_, row) => (
                      <Button type="link" onClick={() => navigate({ providerId: row.id })}>
                        {row.name}
                      </Button>
                    )
                  },
                  { title: 'ID', dataIndex: 'id' },
                  { title: '状态', dataIndex: 'state', render: value => providerStates[value] },
                  {
                    title: '协议',
                    dataIndex: 'protocolProfileId',
                    render: id => capabilities?.protocolProfiles.find(item => item.id === id)?.label ?? id
                  },
                  { title: '服务地址', dataIndex: 'endpoint', ellipsis: true },
                  { title: '配置版本', dataIndex: 'providerConfigVersion' },
                  {
                    title: '凭据状态 / 更新时间',
                    key: 'credential',
                    render: (_, row) =>
                      `${row.credentialSummary.maskedLabel} · ${row.credentialSummary.updatedAt ?? '尚未配置'}`
                  },
                  { title: '关联模型数', key: 'models', render: (_, row) => row.modelCounts.total }
                ]}
              />
            </>
          )}
          {tab === 'models' && (
            <>
              {models.error && <Alert type="error" title={models.error} />}
              <AiTable
                data={models.data}
                page={page}
                pageSize={size}
                onPage={onPage}
                rowKey="id"
                loading={models.loading}
                columns={[
                  {
                    title: '模型名称',
                    key: 'name',
                    render: (_, row) => (
                      <Button type="link" onClick={() => navigate({ modelId: row.id })}>
                        {row.displayName}
                      </Button>
                    )
                  },
                  { title: 'ID / 别名', key: 'alias', render: (_, row) => `${row.id} / ${row.alias}` },
                  { title: 'Provider ID', key: 'provider', render: (_, row) => <ModelProviderCell model={row} /> },
                  {
                    title: '活动绑定',
                    key: 'active',
                    render: (_, row) =>
                      row.active
                        ? row.active.priceRevision === null
                          ? `当前配置 · 映射 ${row.active.revision}`
                          : `历史映射 ${row.active.revision} / 价格 ${row.active.priceRevision}`
                        : '无'
                  },
                  {
                    title: '候选版本 / 检查',
                    key: 'candidate',
                    render: (_, row) =>
                      row.candidate ? `${row.candidate.revision} / ${row.candidate.checkStatus ?? '尚未检查'}` : '无'
                  },
                  { title: '企业默认', key: 'default', render: (_, row) => (row.isDefault ? '是' : '否') },
                  { title: '启停', key: 'enabled', render: (_, row) => (row.enabled ? '已启用' : '未启用') }
                ]}
              />
            </>
          )}
          {tab === 'grants' && (
            <GrantPanel
              subjectType={subjectType}
              subjectId={subjectId}
              departments={header.data?.departments ?? []}
              refreshVersion={detailGeneration}
              navigate={navigate}
            />
          )}
          {tab === 'fleet' && <NativeFleetStatus />}
        </Card>
      )}
      {capabilities && providerEdit && providerEdit.routeKey === location.key && (
        <ProviderEditor
          key={providerEdit.mode + (providerEdit.provider?.id ?? 'new')}
          {...providerEdit}
          capabilities={capabilities}
          onClose={() => setProviderEdit(undefined)}
          onSaved={refresh}
          onAccepted={accepted}
        />
      )}
      {capabilities && modelEdit && modelEdit.routeKey === location.key && (
        <ModelEditor
          key={modelEdit.mode + (modelEdit.model?.id ?? 'new')}
          {...modelEdit}
          onClose={() => setModelEdit(undefined)}
          onSaved={refresh}
        />
      )}
      {defaultEdit === location.key && header.data && (
        <DefaultEditor value={header.data.defaultModel} onClose={() => setDefaultEdit(false)} onSaved={refresh} />
      )}
    </main>
  );
}
function AiAccessBoundary() {
  const location = useLocation();
  const [lost, setLost] = useState(false);
  return lost ? (
    <Result
      status="403"
      title="模型管理权限或会话已失效"
      subTitle="详情和表单输入已清除，请重新登录核对权限。"
      extra={<Button onClick={() => history.push('/admin/login')}>重新登录</Button>}
    />
  ) : (
    <AiAccessContext.Provider value={() => setLost(true)}>
      <AiModelsContent key={location.key} />
    </AiAccessContext.Provider>
  );
}
export default function AiModelsPage() {
  const identity = useEnterpriseStore(state => state.identity);
  const generation = useEnterpriseStore(state => state.generation);
  if (identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE')
    return <Result status="403" title="仅企业管理员可以管理模型和 Provider" />;
  return <AiAccessBoundary key={generation} />;
}
