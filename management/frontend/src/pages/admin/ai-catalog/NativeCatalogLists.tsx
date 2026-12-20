import {
  Alert,
  Button,
  Checkbox,
  Descriptions,
  Input,
  Popover,
  Select,
  Space,
  Tag,
  Typography,
  type TableColumnsType
} from 'antd';
import { useState, type Key, type ReactNode } from 'react';
import type { NativeCredential, NativeDeployment } from '@/api/enterprise/nativeCatalog';
import AiEditorModal from './AiEditorModal';
import AiTable from './AiTable';
import { sourceLabels } from './catalogForm';
import { healthLabels, showTime, type CatalogHealth } from './NativeHealth';
import { millionTokenDisplay } from './NativeModelPriceFields';

type Text = string | undefined | null;
const providerName = (row: NativeDeployment) =>
  row.provider || (row.upstream?.includes('/') ? row.upstream.split('/')[0] : null);
const compare = (a: Text, b: Text) => (a ?? '').localeCompare(b ?? '', 'zh-CN', { numeric: true });
const matches = (search: string, ...fields: Text[]) =>
  !search || fields.some(value => value?.toLowerCase().includes(search.trim().toLowerCase()));
const choices = (items: Text[]) =>
  [...new Set(items.filter((v): v is string => !!v))].sort(compare).map(value => ({ value, label: value }));
const sources = ['DB', 'CONFIG'].map(value => ({ value, label: sourceLabels[value] }));

function useList(initial?: string) {
  const [filters, setFilters] = useState<Record<string, string | undefined>>({ credential: initial });
  const [selected, setSelected] = useState<Key[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const change = (values: typeof filters) => {
    setPage(1);
    setSelected([]);
    setFilters(values);
  };
  return {
    filters,
    selected,
    setSelected,
    pagination: {
      page,
      pageSize,
      onPage(next: number, size: number) {
        setPage(size === pageSize ? next : 1);
        setPageSize(size);
      }
    },
    search: (label: string) => (
      <Input
        allowClear
        aria-label={label}
        placeholder={label}
        style={{ width: 240 }}
        value={filters.search ?? ''}
        onChange={e => change({ ...filters, search: e.target.value })}
      />
    ),
    select: (key: string, label: string, options: Array<{ value: string; label: string }>) => (
      <Select
        aria-label={label}
        placeholder={label}
        allowClear
        showSearch={{ optionFilterProp: 'label' }}
        popupMatchSelectWidth={false}
        style={{ minWidth: 135, maxWidth: 240 }}
        value={filters[key]}
        options={options}
        onChange={value => change({ ...filters, [key]: value })}
      />
    ),
    clear: <Button onClick={() => change({})}>清除筛选</Button>
  };
}

interface ListProps<T> {
  rows: T[];
  initialCredential?: string;
  loading: boolean;
  error?: string;
  toolbar: ReactNode;
  onLink: (credential: string) => void;
  actions: (row: T) => ReactNode;
  onDetail: (row: T) => void;
}

export function DeploymentList({
  rows,
  initialCredential,
  loading,
  error,
  toolbar,
  onLink,
  actions,
  onDetail,
  health,
  check
}: ListProps<NativeDeployment> & {
  health: CatalogHealth;
  check: (rows: NativeDeployment[], batch: boolean) => void;
}) {
  const list = useList(initialCredential);
  const f = list.filters;
  const [visible, setVisible] = useState<string[]>([
    'id',
    'upstream',
    'provider',
    'credential',
    'source',
    'paused',
    'health',
    'price'
  ]);
  const status = (row: NativeDeployment) => health.byId.get(row.id)?.status ?? 'none';
  const checked = (row: NativeDeployment) => health.byId.get(row.id)?.checkedAt;
  const filtered = rows.filter(
    row =>
      matches(
        f.search ?? '',
        row.group,
        row.id,
        row.upstream,
        row.credential,
        providerName(row),
        row.teamId,
        ...row.accessGroups
      ) &&
      (!f.provider || providerName(row) === f.provider) &&
      (!f.group || row.group === f.group) &&
      (!f.credential || row.credential === f.credential) &&
      (!f.routing || (row.paused ? 'paused' : 'active') === f.routing) &&
      (!f.health || status(row) === f.health) &&
      (!f.source || row.source === f.source) &&
      (!f.scope || (row.teamId ? 'team' : 'global') === f.scope) &&
      (!f.team || row.teamId === f.team) &&
      (!f.access || row.accessGroups.includes(f.access))
  );
  const selected = new Set(list.selected);
  const targets = filtered.filter(row => selected.has(row.id));
  const columns: TableColumnsType<NativeDeployment> = [
    {
      key: 'id',
      title: '部署 ID',
      sorter: (a, b) => compare(a.id, b.id),
      render: (_, row) => <Typography.Text copyable>{row.id}</Typography.Text>
    },
    {
      key: 'upstream',
      title: '上游模型',
      sorter: (a, b) => compare(a.upstream, b.upstream),
      render: (_, row) => row.upstream ?? '—'
    },
    {
      key: 'provider',
      title: '供应商',
      sorter: (a, b) => compare(providerName(a), providerName(b)),
      render: (_, row) => providerName(row) ?? '—'
    },
    {
      key: 'credential',
      title: '凭证',
      sorter: (a, b) => compare(a.credential, b.credential),
      render: (_, row) =>
        row.credential ? (
          <Button type="link" onClick={() => onLink(row.credential!)}>
            {row.credential}
          </Button>
        ) : (
          '—'
        )
    },
    {
      key: 'source',
      title: '来源',
      sorter: (a, b) => compare(a.source, b.source),
      render: (_, row) => sourceLabels[row.source]
    },
    {
      key: 'paused',
      title: '路由状态',
      sorter: (a, b) => Number(a.paused) - Number(b.paused),
      render: (_, row) => (row.paused ? <Tag>已暂停</Tag> : <Tag color="green">可路由</Tag>)
    },
    {
      key: 'health',
      title: '最近健康',
      sorter: (a, b) => compare(status(a), status(b)),
      render: (_, row) => (
        <Button type="link" onClick={() => check([row], false)}>
          {healthLabels[status(row)]}
        </Button>
      )
    },
    {
      key: 'time',
      title: '最近检查时间',
      sorter: (a, b) => compare(checked(a), checked(b)),
      render: (_, row) => showTime(checked(row))
    },
    {
      key: 'price',
      title: '费率 / 百万 token',
      render: (_, row) => (
        <>
          <Typography.Text type="secondary">{row.currency === 'CNY' ? 'CNY' : '币种待核验'}</Typography.Text>
          <br />
          输入 {millionTokenDisplay(row.pricing.input_cost_per_token)}
          <br />
          输出 {millionTokenDisplay(row.pricing.output_cost_per_token)}
        </>
      )
    },
    {
      key: 'team',
      title: '网关团队',
      sorter: (a, b) => compare(a.teamId, b.teamId),
      render: (_, row) => row.teamId ?? '—'
    },
    { key: 'access', title: '模型访问组', render: (_, row) => row.accessGroups.join('、') || '—' },
    {
      key: 'creator',
      title: '创建人',
      sorter: (a, b) => compare(a.createdBy, b.createdBy),
      render: (_, row) => row.createdBy ?? '—'
    },
    {
      key: 'updated',
      title: '更新时间',
      sorter: (a, b) => compare(a.updatedAt, b.updatedAt),
      render: (_, row) => showTime(row.updatedAt)
    }
  ];

  return (
    <section className="ai-catalog-list" aria-label="部署模型列表">
      <Space wrap>{toolbar}</Space>
      <Space wrap>
        {list.search('搜索模型组、部署或凭证')}
        {list.select('provider', '筛选供应商', choices(rows.map(providerName)))}
        {list.select('group', '模型组', choices(rows.map(row => row.group)))}
        {list.select('credential', '筛选凭证', choices(rows.map(row => row.credential)))}
        {list.select('source', '模型来源', sources)}
        {list.select('routing', '路由状态', [
          { value: 'active', label: '可路由' },
          { value: 'paused', label: '已暂停' }
        ])}
        {list.select(
          'health',
          '健康结果',
          Object.entries(healthLabels).map(([value, label]) => ({ value, label }))
        )}
        {list.select('scope', '全部归属', [
          { value: 'team', label: '团队专用' },
          { value: 'global', label: '非团队专用' }
        ])}
        {list.select('team', '网关团队', choices(rows.map(row => row.teamId)))}
        {list.select('access', '模型访问组', choices(rows.flatMap(row => row.accessGroups)))}
        {list.clear}
      </Space>
      <Space wrap>
        <Button disabled={!targets.length} onClick={() => check(targets, true)}>
          检查所选（{targets.length}）
        </Button>
        <Button disabled={!filtered.length} onClick={() => check(filtered, true)}>
          检查全部筛选结果（{filtered.length}）
        </Button>
        <Popover
          trigger="click"
          placement="bottomLeft"
          content={
            <Checkbox.Group
              value={visible}
              onChange={setVisible}
              style={{ maxWidth: 360 }}
              options={columns.map(col => ({ value: String(col.key), label: String(col.title) }))}
            />
          }
        >
          <Button>显示列</Button>
        </Popover>
      </Space>
      {error && <Alert type="error" title={error} showIcon />}
      {health.error && (
        <Alert
          type="warning"
          showIcon
          title="未能读取最近健康记录"
          description={health.error}
          action={<Button onClick={() => void health.refresh()}>重新读取</Button>}
        />
      )}
      <AiTable
        rowKey="id"
        rows={filtered}
        {...list.pagination}
        loading={loading}
        rowSelection={{
          preserveSelectedRowKeys: true,
          selectedRowKeys: targets.map(row => row.id),
          onChange: list.setSelected
        }}
        columns={[
          {
            key: 'group',
            title: '模型组',
            sorter: (a, b) => compare(a.group, b.group),
            render: (_, row) => (
              <Button type="link" onClick={() => onDetail(row)}>
                {row.group}
              </Button>
            )
          },
          ...columns.filter(col => visible.includes(String(col.key))),
          { key: 'actions', title: '操作', render: (_, row) => actions(row) }
        ]}
      />
    </section>
  );
}

export function CredentialList({
  rows,
  initialCredential,
  loading,
  error,
  toolbar,
  onLink,
  actions,
  onDetail
}: ListProps<NativeCredential>) {
  const list = useList(initialCredential);
  const f = list.filters;
  const filtered = rows.filter(
    ({ credential: c }) =>
      matches(f.search ?? '', c.name, c.displayName, c.provider) &&
      (!f.credential || f.credential === c.name) &&
      (!f.provider || f.provider === c.provider) &&
      (!f.source || f.source === c.source)
  );
  return (
    <section className="ai-catalog-list" aria-label="凭证列表">
      <Space wrap>{toolbar}</Space>
      <Space wrap>
        {list.search('搜索凭证名称或供应商')}
        {list.select('provider', '筛选凭证供应商', choices(rows.map(row => row.credential.provider)))}
        {list.select('source', '凭证来源', sources)}
        {list.select('credential', '凭证名称', choices(rows.map(row => row.credential.name)))}
        {list.clear}
      </Space>
      {error && <Alert type="error" title={error} showIcon />}
      <AiTable
        rowKey={row => row.credential.name}
        rows={filtered}
        {...list.pagination}
        loading={loading}
        columns={[
          {
            key: 'name',
            title: '凭证名称',
            sorter: (a, b) => compare(a.credential.name, b.credential.name),
            render: (_, row) => (
              <Typography.Text copyable={{ text: row.credential.name }}>
                <Button type="link" onClick={() => onDetail(row)}>
                  {row.credential.name}
                </Button>
              </Typography.Text>
            )
          },
          {
            key: 'display',
            title: '显示名称',
            sorter: (a, b) => compare(a.credential.displayName, b.credential.displayName),
            render: (_, row) => row.credential.displayName || '—'
          },
          {
            key: 'provider',
            title: '供应商',
            sorter: (a, b) => compare(a.credential.provider, b.credential.provider),
            render: (_, row) => row.credential.provider ?? '—'
          },
          {
            key: 'source',
            title: '来源',
            sorter: (a, b) => compare(a.credential.source, b.credential.source),
            render: (_, row) => sourceLabels[row.credential.source]
          },
          { key: 'fields', title: '已配置字段', render: (_, row) => row.credential.fields.join('、') || '—' },
          {
            key: 'count',
            title: '关联部署',
            sorter: (a, b) => a.deployments.length - b.deployments.length,
            render: (_, row) =>
              row.deployments.length ? (
                <Button type="link" onClick={() => onLink(row.credential.name)}>
                  {row.deployments.length} 个
                </Button>
              ) : (
                '—'
              )
          },
          { key: 'actions', title: '操作', render: (_, row) => actions(row) }
        ]}
      />
    </section>
  );
}

export function DeploymentDetail({
  row,
  actions,
  onClose
}: {
  row: NativeDeployment;
  actions: ReactNode;
  onClose: () => void;
}) {
  // Reconstruct only disclosed native fields. Never stringify a provider request or an opaque gateway response.
  const config = JSON.stringify(
    {
      model_name: row.group,
      litellm_params: {
        model: row.upstream,
        api_base: row.endpoint,
        litellm_credential_name: row.credential,
        custom_llm_provider: row.provider,
        use_chat_completions_api: row.useChatCompletions
      },
      model_info: {
        id: row.id,
        mode: row.mode,
        db_model: row.source === 'DB',
        blocked: row.paused,
        team_id: row.teamId,
        access_groups: row.accessGroups,
        max_input_tokens: row.inputTokens,
        max_output_tokens: row.outputTokens,
        ...row.pricing
      }
    },
    (_, value) => value ?? undefined,
    2
  );
  return (
    <AiEditorModal title="部署详情" width={800} onClose={onClose} closeLabel="关闭" footer={actions}>
      <Descriptions
        size="small"
        column={2}
        items={[
          { label: '模型组', children: row.group },
          { label: '来源', children: sourceLabels[row.source] },
          { label: '部署 ID', children: <Typography.Text copyable>{row.id}</Typography.Text>, span: 2 },
          { label: '供应商', children: providerName(row) ?? '—' },
          { label: '上游模型', children: row.upstream ?? '—' },
          { label: '创建人', children: row.createdBy ?? '—' },
          { label: '更新时间', children: showTime(row.updatedAt) }
        ]}
      />
      <Typography.Title level={5}>原生配置（脱敏摘要）</Typography.Title>
      <Typography.Paragraph copyable={{ text: config }}>
        <pre>{config}</pre>
      </Typography.Paragraph>
    </AiEditorModal>
  );
}
