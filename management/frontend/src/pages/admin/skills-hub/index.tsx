import { DownloadOutlined, ReloadOutlined, UploadOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Descriptions, Drawer, Empty, Flex, Input, Modal, Popconfirm, Select, Space, Spin, Table, Tabs, Tag, Typography, message } from 'antd';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { hub, type Entry, type Filters, type Kind, type Plugin, type Submission, type Version, type Receipt, type ReceiptStatus, type Revocation } from '@/api/enterprise/skillsHub';
import { errorText, isUnknownResult } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import ScanPanel from './ScanPanel';
import UploadDialog, { labels, type Target } from './UploadDialog';

const initial: Filters = { page: 1, size: 20, sort: 'updated_at', order: 'desc', query: '', tag: '' };
const states = { pending_review: '待审核', approved: '已发布', rejected: '已拒绝', withdrawn: '已撤回' };
const date = (value?: string) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '—';

function useLoad<T>(load: () => Promise<T>, active = true) {
  const [tick, setTick] = useState(0);
  const key = useMemo(() => ({ load, active, tick }), [load, active, tick]);
  const [response, setResponse] = useState<{ key: typeof key; error?: string; value?: T }>();
  const busy = response?.key !== key;
  const { error, value } = busy ? {} : response;
  useEffect(() => {
    if (!key.active) return;
    let live = true;
    void key.load().then(data => { if (live) setResponse({ key, value: data }); })
      .catch(reason => { if (live) setResponse({ key, error: errorText(reason) }); });
    return () => { live = false; };
  }, [key]);
  const retry = () => setTick(n => n + 1);
  const warning = error && <Alert showIcon type="error" title={error} action={<Button onClick={retry}>重试</Button>} />;
  return { value, busy, warning, retry };
}

function Tags({ entry }: { entry: Entry }) {
  return <Space size={[0, 4]} wrap>{entry.tags.map(tag => <Tag key={tag}>{tag}</Tag>)}</Space>;
}

function Components({ plugin }: { plugin: Plugin }) {
  return <Card size="small" title="插件内容">
    <Descriptions column={1} size="small" items={[
      { label: '内含 Skills', children: plugin.skills.map(skill => <Tag key={skill}>{skill}</Tag>) },
      { label: 'MCP', children: plugin.mcp ? '已包含配置' : '无' },
      { label: 'Hooks', children: plugin.hooks ? '已包含配置' : '无' },
      { label: 'SHA-256', children: <Typography.Text copyable style={{ overflowWrap: 'anywhere' }}>{plugin.sha256}</Typography.Text> }
    ]} />
  </Card>;
}

function Download({ entry }: { entry: Entry }) {
  const [busy, setBusy] = useState(false);
  return <Button icon={<DownloadOutlined />} loading={busy} onClick={() => {
    setBusy(true);
    void hub.download(entry).catch(failure => message.error(errorText(failure))).finally(() => setBusy(false));
  }}>下载</Button>;
}

interface RepublishProps {
  entry: Entry;
  version?: Version;
  close: () => void;
  done: () => void;
}

function Republish({ entry, version, close, done }: RepublishProps) {
  const { value: proof, busy, warning } = useLoad(useCallback(() => hub.evidence(entry.name, version?.id), [entry.name, version]));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    if (!proof || saving) return;
    setSaving(true);
    try {
      await hub.republish(entry, proof, version?.id);
      void message.success(version ? '历史归档已作为新版本发布' : '已重新上架');
      done();
    } catch (reason) { setError(errorText(reason)); }
    finally { setSaving(false); }
  };
  return <Modal open title={version ? '恢复历史版本' : '重新上架'} onCancel={close} okText="确认发布"
    confirmLoading={saving} okButtonProps={{ disabled: !proof || !!error }} onOk={() => void submit()}>
    <Flex vertical gap={12}>
      <Typography.Text strong>{entry.name} · {version?.version ?? entry.version}</Typography.Text>
      <div>{version ? '保留当前版本记录，使用所选归档发布新的修订版本。' : '重新开放当前版本的市场详情和下载。'}</div>
      {warning}
      {entry.forceDisabled && <Alert type="warning" showIcon title="重新上架后，旧副本仍保持停用，员工需要重新安装或更新。" />}
      {busy && <Spin />}
      {proof && <>
        <Alert showIcon type="success" title="原归档扫描完整，风险分 0，无风险发现" />
        <div>{date(proof.completed)} · {proof.mode === 'static+llm' ? '静态 + LLM 增强' : '静态扫描'}</div>
        <Typography.Text copyable style={{ overflowWrap: 'anywhere' }}>SHA-256　{proof.digest}</Typography.Text>
      </>}
      {error && <Alert type="error" title={error} />}
    </Flex>
  </Modal>;
}

const receiptLabels: Record<ReceiptStatus, string> = {
  UNCONFIRMED: '未确认', WAITING: '等待当前轮结束', DISABLED: '已停用',
  NOT_INSTALLED: '未安装', FAILED: '停用失败', UNSUPPORTED: '客户端不支持'
};
const receiptReasons: Record<string, string> = {
  INSTALL_CONFLICT: '安装冲突', RUNTIME_UNVERIFIED: '无法核实运行状态', STORAGE_ERROR: '本机配置写入失败',
  INCOMPATIBLE_RUNTIME: '运行时版本不支持', POLICY_UNAVAILABLE: '策略核验失败', GOAL_PAUSE_FAILED: '未能暂停目标续轮'
};

function ReceiptDialog({ id, entry, submitted, close }: {
  id: string; entry: Entry; submitted?: Revocation; close: () => void
}) {
  const [page, setPage] = useState(1);
  const { value, busy, warning, retry } = useLoad(useCallback(async () => {
    const snapshot = await hub.results(id, page);
    if (snapshot.operationId !== id || snapshot.itemId !== entry.id ||
      (submitted && submitted.revocationRevision !== snapshot.revocationRevision)) {
      throw new Error('停用记录与当前操作不匹配，请刷新后核对。');
    }
    return snapshot;
  }, [id, entry.id, submitted, page]));
  return <Modal open width={820} title={'在线客户端停用结果 · ' + entry.name} onCancel={close} footer={[
    <Button key="refresh" loading={busy} icon={<ReloadOutlined />} onClick={retry}>刷新结果</Button>,
    <Button key="close" type="primary" onClick={close}>关闭</Button>
  ]}>
    <Flex vertical gap={14}>
      {submitted && <Alert type={value || submitted.receiptsAvailable ? 'success' : 'warning'} showIcon
        title={value || submitted.receiptsAvailable ? '服务端已强制下架，客户端停用情况以回执为准。' : '已下架，客户端结果暂不可用。'} />}
      <Typography.Text type="secondary">只统计操作时在线的客户端，同一员工的不同设备分别计数。结果保留 24 小时。</Typography.Text>
      {warning}
      {busy && <Spin />}
      {value && <>
        <Flex wrap gap={16} justify="space-between">
          <Typography.Text strong>在线客户端 {value.total} 台</Typography.Text>
          <Typography.Text type="secondary">发起于 {date(value.startedAt)} · 停用编号 {value.revocationRevision}</Typography.Text>
        </Flex>
        <Space wrap size={[0, 8]}>
          {(Object.keys(receiptLabels) as ReceiptStatus[]).map(state =>
            <Tag key={state} color={state === 'DISABLED' ? 'green' : state === 'FAILED' ? 'red' : state === 'WAITING' ? 'gold' : undefined}>
              {receiptLabels[state]} {value.counts[state] ?? 0}
            </Tag>)}
        </Space>
        <Table<Receipt> size="small" dataSource={value.items} rowKey="session" scroll={{ x: 680 }}
          locale={{ emptyText: '操作时没有在线客户端' }}
          pagination={{ current: page, pageSize: 20, total: value.total, onChange: setPage, showSizeChanger: false, hideOnSinglePage: true }}
          columns={[
            { title: '员工', dataIndex: 'employee' }, { title: '会话标识', dataIndex: 'session' },
            { title: '进度', render: (_, row) => receiptLabels[row.status] ?? '未确认' },
            { title: '更新时间', dataIndex: 'updatedAt', render: date },
            { title: '原因', render: (_, row) => row.reasonCode ? receiptReasons[row.reasonCode] ?? '客户端未能确认' : '—' }
          ]} />
      </>}
    </Flex>
  </Modal>;
}

function RevocationActions({ entry, done }: { entry: Entry; done: () => void }) {
  const [operation, setOperation] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [unknown, setUnknown] = useState(false);
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<{ id: string; submitted?: Revocation }>();
  if (!entry.canRevoke || !entry.id || !entry.updated_at) return null;
  const submit = async () => {
    if (saving || !operation || unknown) return;
    setSaving(true);
    try {
      const committed = await hub.revoke(entry, operation, reason);
      setOperation('');
      setResult({ id: operation, submitted: committed });
    } catch (failure) {
      setError(errorText(failure));
      setUnknown(isUnknownResult(failure));
    } finally { setSaving(false); }
  };
  return <>
    {!entry.forceDisabled && <Button danger onClick={() => {
      setOperation(crypto.randomUUID()); setReason(''); setError(''); setUnknown(false);
    }}>强制下架</Button>}
    {entry.lastRevocationId && <Button onClick={() => setResult({ id: entry.lastRevocationId! })}>停用结果</Button>}
    {operation && <Modal open title={'强制下架 ' + entry.name + ' · ' + entry.version} okText={unknown ? '查询本次结果' : '确认强制下架'}
      okButtonProps={{ danger: !unknown }} confirmLoading={saving} cancelButtonProps={{ disabled: saving }}
      onCancel={() => { if (!saving) { setOperation(''); if (unknown) done(); } }}
      onOk={() => unknown ? setResult({ id: operation }) : void submit()}>
      <Flex vertical gap={12}>
        <Alert showIcon type="warning" title="停止展示和下载，并停用员工已安装的副本。"
          description="在线客户端允许当前轮执行完成，从下一轮起停用。离线客户端重新连接时核验。重新上架后员工必须重新安装或更新。" />
        <Input placeholder="下架原因（可选）" value={reason} disabled={saving || unknown} showCount maxLength={300} onChange={event => setReason(event.target.value)} />
        {error && <Alert type="error" title={error} description={unknown ? '提交结果尚未确认，请先查询本次操作或刷新列表核对。' : undefined} />}
      </Flex>
    </Modal>}
    {result && <ReceiptDialog {...result} entry={entry} close={() => {
      setResult(undefined);
      if (result.submitted || unknown) { setOperation(''); done(); }
    }} />}
  </>;
}

function Unlisted({ close }: { close: () => void }) {
  const [page, setPage] = useState(1);
  const [selected, select] = useState<Entry>();
  const { value, busy, warning, retry } = useLoad(useCallback(() => hub.unlisted(page), [page]));
  return <Drawer open title="已下架" onClose={close} size={780}>
    {warning}
    <Table<Entry> rowKey="name" loading={busy} dataSource={value?.items}
      pagination={{ current: page, total: value?.total, pageSize: 20, onChange: setPage, showSizeChanger: false }}
      columns={[{ title: '名称', dataIndex: 'name' }, { title: '类型', render: (_, item) => labels[item.type] },
        { title: '版本', dataIndex: 'version' }, { title: '操作', render: (_, item) =>
          <Space wrap>{item.forceDisabled && <Tag color="red">强制停用</Tag>}
            <Button onClick={() => select(item)}>重新上架</Button>
            <RevocationActions entry={item} done={retry} />
          </Space> }]} />
    {selected && <Republish entry={selected} close={() => select(undefined)} done={() => {
      select(undefined);
      if (page > 1 && value?.items.length === 1) setPage(page - 1);
      else retry();
    }} />}
  </Drawer>;
}

function Detail({ name, close, edit, done }: { name: string; close: () => void; edit: ListProps['edit']; done: () => void }) {
  const admin = useEnterpriseStore(state => state.identity?.role === 'ENTERPRISE_ADMIN');
  const [offsets, setOffsets] = useState([0]);
  const [version, select] = useState<Version>();
  const { value: entry, busy, warning } = useLoad(useCallback(() => hub.detail(name, offsets.at(-1)), [name, offsets]));
  const unlist = async () => {
    if (!entry) return;
    try { await hub.unlist(entry); void message.success('已下架'); done(); }
    catch (reason) { void message.error(errorText(reason)); }
  };
  return <Drawer open size={660} title={name} onClose={close} loading={busy}>
    {warning}
    {entry && <Flex vertical gap={18}>
      <Space wrap><Tag color="blue">{labels[entry.type]}</Tag><Tag>{entry.version}</Tag><Tag color="green">扫描通过</Tag></Space>
      <div>{entry.description || '暂无描述'}</div>
      <Tags entry={entry} />
      <Space wrap><Download entry={entry} /><Button icon={<UploadOutlined />} onClick={() => edit({ type: entry.type, current: entry })}>提交新版本</Button>
        {admin && <Popconfirm title="下架后将停止市场展示和下载" description="员工已安装的副本仍可继续使用。" okText="确认下架" onConfirm={unlist}>
          <Button danger>下架</Button>
        </Popconfirm>}
        {admin && <RevocationActions entry={entry} done={done} />}
      </Space>
      {entry.plugin && <Components plugin={entry.plugin} />}
      <Table<Version> size="small" title={() => '版本记录'} rowKey="id" dataSource={entry.versions} pagination={false}
        columns={[{ title: '版本', dataIndex: 'version' }, { title: '描述', dataIndex: 'description' },
          { title: '发布时间', dataIndex: 'published_at', render: date },
          { title: '操作', hidden: !admin, render: (_, item) => item.version === entry.version ? '当前版' :
            <Button size="small" onClick={() => select(item)}>恢复</Button> }]} />
      <Flex gap={10} justify="end">
        {offsets.length > 1 && <Button onClick={() => setOffsets(offsets.slice(0, -1))}>较新版本</Button>}
        {entry.nextOffset !== undefined && <Button onClick={() => setOffsets([...offsets, entry.nextOffset!])}>更早版本</Button>}
      </Flex>
      {version && <Republish entry={entry} version={version} close={() => select(undefined)} done={done} />}
    </Flex>}
  </Drawer>;
}

interface ListProps { active: boolean; edit: (target: Target) => void }
function Market({ type, active, edit }: ListProps & { type: Kind }) {
  const [filters, set] = useState(initial);
  const [name, setName] = useState('');
  const search = (changes: Partial<Filters>) => set(old => ({ ...old, page: 1, ...changes }));
  const { value, busy, warning, retry } = useLoad(useCallback(() => hub.market(type, filters), [type, filters]), active);
  return <Flex vertical gap={16}>
    <Flex gap={10} wrap justify="space-between">
      <Space wrap>
        <Input.Search allowClear placeholder="搜索名称、描述或作者" defaultValue={filters.query} onSearch={query => search({ query })} style={{ width: 260 }} />
        <Input.Search allowClear placeholder="筛选用途标签" defaultValue={filters.tag} onSearch={tag => search({ tag })} style={{ width: 190 }} />
        <Select aria-label="排序" value={filters.sort} style={{ width: 130 }} options={[
          { value: 'updated_at', label: '更新时间' }, { value: 'created_at', label: '创建时间' },
          { value: 'download_count', label: '下载量' }, { value: 'name', label: '名称' }
        ]} onChange={sort => search({ sort })} />
        <Button onClick={() => search({ order: filters.order === 'asc' ? 'desc' : 'asc' })}>{filters.order === 'asc' ? '升序' : '降序'}</Button>
        <Button aria-label="刷新" icon={<ReloadOutlined />} onClick={retry} />
      </Space>
      <Button type="primary" icon={<UploadOutlined />} onClick={() => edit({ type })}>上传 {labels[type]}</Button>
    </Flex>
    {warning}
    <Table<Entry> loading={busy} rowKey="name" dataSource={value?.items || []} scroll={{ x: 800 }}
      locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={'暂无符合条件的 ' + labels[type]} /> }}
      pagination={{ current: filters.page, pageSize: filters.size, total: value?.total || 0, showTotal: total => '共 ' + total + ' 条',
        showSizeChanger: true, pageSizeOptions: [20, 50, 100], onChange: (page, size) => search({ page: size !== filters.size ? 1 : page, size }) }}
      columns={[
        { title: '名称', width: '35%', render: (_, entry) => <Flex vertical align="start">
          <Typography.Link onClick={() => setName(entry.name)}>{entry.name}</Typography.Link>
          <Typography.Text type="secondary" ellipsis={{ tooltip: true }} style={{ maxWidth: 310 }}>{entry.description}</Typography.Text>
        </Flex> },
        { title: '标签', render: (_, entry) => <Tags entry={entry} /> },
        { title: '版本', dataIndex: 'version' }, { title: '下载量', dataIndex: 'download_count', render: count => count ?? 0 },
        { title: '更新时间', dataIndex: 'updated_at', render: date },
        { title: '操作', render: (_, entry) => <Space><Button type="link" onClick={() => setName(entry.name)}>详情</Button><Download entry={entry} /></Space> }
      ]} />
    {name && <Detail name={name} close={() => setName('')} done={() => { setName(''); retry(); }}
      edit={target => { setName(''); edit(target); }} />}
  </Flex>;
}

function Review({ id, publish, admin, close, done, edit }: {
  id: string; publish: boolean; admin: boolean; close: () => void; done: (text: string) => void; edit: ListProps['edit']
}) {
  const { value: row, warning, busy } = useLoad(useCallback(() => hub.submission(id), [id]));
  const [scanning, setScanning] = useState(publish);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const change = async (action: () => Promise<void>, text: string) => {
    setSaving(true);
    try { await action(); done(text); }
    catch (failure) { void message.error(errorText(failure)); }
    finally { setSaving(false); }
  };
  const pending = row?.status === 'pending_review';
  return <Drawer open size={740} title="提交详情" onClose={close}>
    {busy && <Spin />}
    {warning}
    {row && <Flex vertical gap={16}>
      <Space wrap><Typography.Title level={4} style={{ margin: 0 }}>{row.skill_name}</Typography.Title>
        <Tag>{labels[row.proposal.type]}</Tag><Tag color={pending ? 'gold' : undefined}>{states[row.status]}</Tag></Space>
      <Typography.Text type="secondary">{row.submitted_by} · {date(row.created_at)} · 修订 {row.revision}</Typography.Text>
      <Flex gap={12} wrap>
        {[row.current, row.proposal].map((entry, index) => <Card key={index} size="small" style={{ flex: '1 1 240px' }}
          title={index ? '提交版本' : '当前版本'} extra={entry?.version}>
          {entry ? <Flex vertical gap={10}><div>{entry.description || '暂无描述'}</div><Tags entry={entry} /></Flex> : '暂无已上架版本'}
        </Card>)}
      </Flex>
      {row.plugin && <Components plugin={row.plugin} />}
      {row.rejection_reason && <Alert showIcon type="warning" title="拒绝原因" description={row.rejection_reason} />}
      {pending && <Space wrap>
        {row.can_edit && <>
          <Button onClick={() => edit({ type: row.proposal.type, submission: row })}>编辑提交</Button>
          <Popconfirm title="确认撤回这次提交？" onConfirm={() => change(() => hub.withdraw(row), '已撤回')}><Button loading={saving}>撤回</Button></Popconfirm>
        </>}
        {admin && <>
          <Button danger onClick={() => setRejecting(true)}>拒绝</Button>
          {!scanning && <Button type="primary" onClick={() => setScanning(true)}>发布</Button>}
        </>}
      </Space>}
      {admin && pending && scanning && <ScanPanel row={row} onPublished={() => done('已发布到市场')} />}
      <Modal open={rejecting} title="拒绝提交" onCancel={() => setRejecting(false)} confirmLoading={saving} okText="确认拒绝" cancelText="取消"
        okButtonProps={{ danger: true, disabled: !reason.trim() }} onOk={() => change(() => hub.reject(row, reason.trim()), '已拒绝')}>
        <Input.TextArea rows={3} placeholder="请输入拒绝原因" value={reason} onChange={event => setReason(event.target.value)} maxLength={2000} />
      </Modal>
    </Flex>}
  </Drawer>;
}

function Submissions({ active, edit, admin }: ListProps & { admin: boolean }) {
  const [unlisted, showUnlisted] = useState(false);
  const [page, setPage] = useState(1);
  const [selected, select] = useState<{ id: string; publish: boolean }>();
  const { value, busy, warning, retry } = useLoad(useCallback(() => hub.submissions(page), [page]), active);
  return <Flex vertical gap={12}>
    <Flex justify="end" gap={10}>
      {admin && <Button onClick={() => showUnlisted(true)}>已下架</Button>}
      <Button onClick={retry} icon={<ReloadOutlined />}>刷新</Button>
    </Flex>
    {admin && unlisted && <Unlisted close={() => showUnlisted(false)} />}
    {warning}
    <Table<Submission> loading={busy} rowKey="id" dataSource={value?.items || []} pagination={false} scroll={{ x: 810 }}
      columns={[
        { title: '名称', render: (_, row) => <Typography.Link onClick={() => select({ id: row.id, publish: false })}>{row.skill_name}</Typography.Link> },
        { title: '类型', render: (_, row) => labels[row.proposal.type] },
        { title: '变更', render: (_, row) => (row.operation === 'create' ? '新增 ' : '更新 ') + (row.proposal.version || '') },
        { title: '提交人', dataIndex: 'submitted_by' }, { title: '提交时间', dataIndex: 'created_at', render: date },
        { title: '状态', render: (_, row) => <Tag color={row.status === 'pending_review' ? 'gold' : row.status === 'approved' ? 'green' : undefined}>{states[row.status]}</Tag> },
        { title: '操作', render: (_, row) => <Space>
          <Button type="link" onClick={() => select({ id: row.id, publish: false })}>详情</Button>
          {admin && row.status === 'pending_review' && <Button onClick={() => select({ id: row.id, publish: true })}>发布</Button>}
        </Space> }
      ]} />
    <Flex justify="end" gap={10} align="center">
      <Button disabled={busy || page === 1} onClick={() => setPage(page - 1)}>上一页</Button>第 {page} 页
      <Button disabled={busy || !value?.more} onClick={() => setPage(page + 1)}>下一页</Button>
    </Flex>
    {selected && <Review {...selected} admin={admin} close={() => select(undefined)}
      done={text => { void message.success(text); select(undefined); retry(); }}
      edit={target => { select(undefined); edit(target); }} />}
  </Flex>;
}

export default function SkillsHub() {
  const admin = useEnterpriseStore(state => state.identity?.role === 'ENTERPRISE_ADMIN');
  const [tab, setTab] = useState('SKILL');
  const [target, edit] = useState<Target>();
  const [changed, setChanged] = useState(0);
  return <Card title="插件中心">
    <Tabs activeKey={tab} onChange={setTab} items={[
      { key: 'SKILL', label: 'Skills', children: <Market type="SKILL" active={tab === 'SKILL'} edit={edit} /> },
      { key: 'PLUGIN', label: 'Plugins', children: <Market type="PLUGIN" active={tab === 'PLUGIN'} edit={edit} /> },
      { key: 'submissions', label: admin ? '提交' : '我的提交',
        children: <Submissions active={tab === 'submissions'} edit={edit} admin={admin} key={changed} /> }
    ]} />
    {target && <UploadDialog target={target} close={() => edit(undefined)} done={() => {
      void message.success('已提交审核'); edit(undefined); setTab('submissions'); setChanged(n => n + 1);
    }} />}
  </Card>;
}
