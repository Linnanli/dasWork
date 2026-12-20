import { history, useLocation } from '@umijs/max';
import { Alert, Button, Descriptions, Form, Input, Space, Table, Tabs, Tag, Typography } from 'antd';
import { useState } from 'react';
import { getAiDefaultModel } from '@/api/enterprise/ai';
import {
  changeCatalogOwner,
  checkNativeDeployment,
  getCatalogMigration,
  listNativeCredentials,
  listNativeDeployments,
  type CatalogOwnership,
  type NativeCredential,
  type NativeDeployment
} from '@/api/enterprise/nativeCatalog';
import AiEditorModal from './AiEditorModal';
import AiTable from './AiTable';
import { sourceLabels, validated } from './catalogForm';
import { CatalogPriceEditor, CatalogRetryEditor } from './CatalogSettingsEditor';
import DefaultEditor from './DefaultEditor';
import NativeAddDeployment from './NativeAddDeployment';
import {
  NativeCatalogAction,
  NativeCredentialEditor,
  NativeDeploymentEditor,
  useNativeWrite,
  type NativeAction
} from './NativeCatalogEditors';
import NativeGrantEditor from './NativeGrantEditor';
import { millionTokenDisplay } from './NativeModelPriceFields';
import OperationDetail from './OperationDetail';
import { useAiRead } from './useAiRead';

type Modal =
  | { view: 'add-deployment' }
  | { view: 'deployment'; row: NativeDeployment }
  | { view: 'credential'; row?: NativeCredential; deployment?: NativeDeployment }
  | { view: 'health'; row: NativeDeployment }
  | { view: 'retry'; id?: string }
  | { view: 'action'; action: NativeAction }
  | { view: 'price' | 'default' | 'migration' | 'grants' };

export default function NativeCatalogPage({
  ownership,
  onOwnerChanged
}: {
  ownership: CatalogOwnership;
  onOwnerChanged: () => void;
}) {
  const location = useLocation();
  const route = new URLSearchParams(location.search);
  const tab = route.get('tab') === 'credentials' ? 'credentials' : 'models';
  const operation = route.get('operationId');
  const changeRoute = (key: string, value?: string) => {
    const next = new URLSearchParams(location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    history.push(location.pathname + (next.size ? '?' + next.toString() : ''));
  };
  const active = ownership.owner === 'LITELLM';
  const [modal, setModal] = useState<Modal>();
  const [modelPage, setModelPage] = useState(1);
  const [modelSize, setModelSize] = useState(20);
  const [credentialPage, setCredentialPage] = useState(1);
  const [credentialSize, setCredentialSize] = useState(20);
  const [search, setSearch] = useState('');
  const [credentialSearch, setCredentialSearch] = useState('');
  const deployments = useAiRead('native-deployments:' + active, () =>
    active ? listNativeDeployments() : Promise.resolve(undefined)
  );
  const credentials = useAiRead('native-credentials:' + active, () =>
    active ? listNativeCredentials() : Promise.resolve(undefined)
  );
  const defaults = useAiRead('native-default:' + modal?.view, () =>
    modal?.view === 'default' ? getAiDefaultModel() : Promise.resolve(undefined)
  );
  const close = () => setModal(undefined);
  const refresh = () => {
    void deployments.refresh();
    void credentials.refresh();
  };
  const deploymentRows = deployments.data?.items ?? [];
  const credentialRows = credentials.data?.items ?? [];
  const defaultOptions = new Map<string, { value: string; label: string; disabled: boolean }>();
  for (const row of deploymentRows) {
    const id = row.enterpriseGroupId;
    if (!id || (!row.paused && defaultOptions.get(id)?.disabled === false)) continue;
    if (!defaultOptions.has(id) || !row.paused)
      defaultOptions.set(id, { value: id, label: row.group, disabled: row.paused });
  }
  const models = deploymentRows.filter(row => matches(search, row.group, row.upstream, row.credential, row.id));
  const keys = credentialRows.filter(row =>
    matches(credentialSearch, row.credential.name, row.credential.displayName, row.credential.provider)
  );
  return (
    <main className="ai-models-page" tabIndex={-1}>
      <Typography.Title level={2} className="ai-catalog-title">
        模型与凭证
      </Typography.Title>
      {!active && (
        <Alert
          type="warning"
          title={ownership.owner === 'JAVA' ? '现有模型目录待迁移' : '模型目录正在切换'}
          action={
            ownership.manageGateway && (
              <Button onClick={() => setModal({ view: 'migration' })}>
                {ownership.owner === 'JAVA' ? '核对并切换目录' : '查看切换进度'}
              </Button>
            )
          }
        />
      )}
      {operation ? (
        <OperationDetail
          key={operation}
          operationId={operation}
          onChanged={refresh}
          onBack={() => changeRoute('operationId')}
        />
      ) : (
        active && (
          <Tabs
            activeKey={tab}
            onChange={value => changeRoute('tab', value)}
            items={[
              {
                key: 'models',
                label: '模型',
                children: (
                  <>
                    <Space wrap>
                      <Input.Search
                        placeholder="搜索模型组、部署或凭证"
                        onSearch={value => {
                          setSearch(value);
                          setModelPage(1);
                        }}
                      />
                      <Button type="primary" onClick={() => setModal({ view: 'add-deployment' })}>
                        添加部署
                      </Button>
                      <Button onClick={() => setModal({ view: 'grants' })}>模型授权</Button>
                      <Button onClick={() => setModal({ view: 'default' })}>企业默认模型</Button>
                      {ownership.manageGateway && <Button onClick={() => setModal({ view: 'retry' })}>全局重试</Button>}
                      {ownership.manageGateway && <Button onClick={() => setModal({ view: 'price' })}>价格来源</Button>}
                      {ownership.manageGateway && ownership.hasMigration && (
                        <Button onClick={() => setModal({ view: 'migration' })}>目录切换记录</Button>
                      )}
                      <Button onClick={refresh}>刷新</Button>
                    </Space>
                    {deployments.error && <Alert type="error" showIcon title={deployments.error} />}
                    <AiTable
                      rowKey="id"
                      data={page(models, modelPage, modelSize)}
                      page={modelPage}
                      pageSize={modelSize}
                      onPage={(next, size) => {
                        setModelPage(size === modelSize ? next : 1);
                        setModelSize(size);
                      }}
                      loading={deployments.loading}
                      columns={[
                        { title: '模型组', dataIndex: 'group' },
                        { title: '部署 ID', render: (_, row) => <Typography.Text copyable>{row.id}</Typography.Text> },
                        { title: '上游模型', render: (_, row) => row.upstream ?? '—' },
                        {
                          title: '凭证',
                          render: (_, row) =>
                            row.credential ? (
                              <Button
                                type="link"
                                onClick={() => {
                                  setCredentialSearch(row.credential!);
                                  setCredentialPage(1);
                                  changeRoute('tab', 'credentials');
                                }}
                              >
                                {row.credential}
                              </Button>
                            ) : (
                              '—'
                            )
                        },
                        { title: '来源', render: (_, row) => sourceLabels[row.source] ?? row.source },
                        {
                          title: '路由状态',
                          render: (_, row) => (row.paused ? <Tag>已暂停</Tag> : <Tag color="green">可路由</Tag>)
                        },
                        {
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
                          title: '操作',
                          render: (_, row) => (
                            <Space>
                              {row.source === 'DB' && (
                                <Button type="link" onClick={() => setModal({ view: 'deployment', row })}>
                                  编辑
                                </Button>
                              )}
                              {row.pendingRename && (
                                <Button
                                  type="link"
                                  onClick={() =>
                                    setModal({
                                      view: 'action',
                                      action: { type: 'cancelRename', deployment: row, destination: row.pendingRename! }
                                    })
                                  }
                                >
                                  取消改名
                                </Button>
                              )}
                              <Button type="link" onClick={() => setModal({ view: 'health', row })}>
                                健康检查
                              </Button>
                              <Button type="link" onClick={() => setModal({ view: 'retry', id: row.id })}>
                                重试设置
                              </Button>
                              <Button
                                type="link"
                                onClick={() =>
                                  setModal({ view: 'action', action: { type: 'routing', deployment: row } })
                                }
                              >
                                {row.paused ? '恢复' : '暂停'}
                              </Button>
                              <Button type="link" onClick={() => setModal({ view: 'credential', deployment: row })}>
                                另存凭证
                              </Button>
                              {row.source === 'DB' && (
                                <Button
                                  type="link"
                                  danger
                                  onClick={() =>
                                    setModal({ view: 'action', action: { type: 'deleteDeployment', deployment: row } })
                                  }
                                >
                                  删除
                                </Button>
                              )}
                            </Space>
                          )
                        }
                      ]}
                    />
                  </>
                )
              },
              {
                key: 'credentials',
                label: '凭证',
                children: (
                  <>
                    <Space wrap>
                      <Input.Search
                        key={credentialSearch}
                        defaultValue={credentialSearch}
                        placeholder="搜索凭证名称或供应商"
                        onSearch={value => {
                          setCredentialSearch(value);
                          setCredentialPage(1);
                        }}
                      />
                      <Button type="primary" onClick={() => setModal({ view: 'credential' })}>
                        添加凭证
                      </Button>
                      <Button onClick={refresh}>刷新</Button>
                    </Space>
                    {credentials.error && <Alert type="error" showIcon title={credentials.error} />}
                    <AiTable
                      rowKey={row => row.credential.name}
                      data={page(keys, credentialPage, credentialSize)}
                      page={credentialPage}
                      pageSize={credentialSize}
                      loading={credentials.loading}
                      onPage={(next, size) => {
                        setCredentialPage(size === credentialSize ? next : 1);
                        setCredentialSize(size);
                      }}
                      columns={[
                        { title: '凭证名称', render: (_, row) => row.credential.name },
                        { title: '显示名称', render: (_, row) => row.credential.displayName ?? '—' },
                        { title: '供应商', render: (_, row) => row.credential.provider ?? '—' },
                        {
                          title: '来源',
                          render: (_, row) => sourceLabels[row.credential.source] ?? row.credential.source
                        },
                        {
                          title: '关联部署',
                          render: (_, row) =>
                            row.deployments.length ? (
                              <Button
                                type="link"
                                onClick={() => {
                                  setSearch(row.credential.name);
                                  setModelPage(1);
                                  changeRoute('tab', 'models');
                                }}
                              >
                                {row.deployments.length} 个
                              </Button>
                            ) : (
                              '—'
                            )
                        },
                        {
                          title: '操作',
                          render: (_, row) =>
                            row.credential.source === 'DB' ? (
                              <Space>
                                <Button type="link" onClick={() => setModal({ view: 'credential', row })}>
                                  编辑
                                </Button>
                                <Button
                                  type="link"
                                  danger
                                  onClick={() =>
                                    setModal({
                                      view: 'action',
                                      action: { type: 'deleteCredential', name: row.credential.name }
                                    })
                                  }
                                >
                                  删除
                                </Button>
                              </Space>
                            ) : (
                              <Typography.Text type="secondary">配置文件维护</Typography.Text>
                            )
                        }
                      ]}
                    />
                  </>
                )
              }
            ]}
          />
        )
      )}
      {modal?.view === 'add-deployment' && (
        <NativeAddDeployment credentials={credentialRows} onChanged={refresh} onClose={close} />
      )}
      {modal?.view === 'deployment' && (
        <NativeDeploymentEditor
          deployment={modal.row}
          credentials={credentialRows}
          onChanged={refresh}
          onClose={close}
        />
      )}
      {modal?.view === 'credential' && (
        <NativeCredentialEditor entry={modal.row} deployment={modal.deployment} onChanged={refresh} onClose={close} />
      )}
      {modal?.view === 'action' && <NativeCatalogAction action={modal.action} onChanged={refresh} onClose={close} />}
      {modal?.view === 'health' && <NativeHealth row={modal.row} onClose={close} />}
      {modal?.view === 'retry' && <CatalogRetryEditor id={modal.id} onClose={close} onSaved={refresh} />}
      {modal?.view === 'price' && <CatalogPriceEditor onClose={close} />}
      {modal?.view === 'grants' && (
        <NativeGrantEditor
          models={[...defaultOptions.values()].map(({ value, label }) => ({ value, label }))}
          onClose={close}
        />
      )}
      {modal?.view === 'default' &&
        (defaults.data ? (
          <DefaultEditor
            value={defaults.data}
            nativeModels={[...defaultOptions.values()]}
            onClose={close}
            onSaved={refresh}
          />
        ) : (
          <AiEditorModal title="企业默认模型" onClose={close} closeLabel="关闭">
            {defaults.error ? (
              <Alert
                type="error"
                title={defaults.error}
                action={<Button onClick={() => void defaults.refresh()}>重试</Button>}
              />
            ) : (
              '正在读取默认模型'
            )}
          </AiEditorModal>
        ))}
      {modal?.view === 'migration' && (
        <NativeCatalogMigration
          ownership={ownership}
          onClose={close}
          onChanged={() => {
            onOwnerChanged();
            close();
          }}
        />
      )}
    </main>
  );
}

function matches(search: string, ...fields: Array<string | null>) {
  return fields.some(value => value?.toLowerCase().includes(search.trim().toLowerCase()));
}

function page<T>(rows: T[], page: number, pageSize: number) {
  return {
    items: rows.slice((page - 1) * pageSize, page * pageSize),
    page,
    pageSize,
    total: rows.length,
    asOf: new Date().toLocaleString()
  };
}

function NativeHealth({ row, onClose }: { row: NativeDeployment; onClose: () => void }) {
  const [result, setResult] = useState<{ healthy: number; unhealthy: number }>();
  const write = useNativeWrite();
  return (
    <AiEditorModal
      title="部署健康检查"
      onClose={onClose}
      closeLabel="关闭"
      confirmLoading={write.busy}
      footer={
        <Button
          type="primary"
          loading={write.busy}
          onClick={() => void write.send(() => checkNativeDeployment(row.id), setResult)}
        >
          执行检查
        </Button>
      }
    >
      <Typography.Paragraph>
        {row.group} · {row.id}
      </Typography.Paragraph>
      {write.failure && <Alert type="error" title={write.failure.message} />}
      {result && (
        <Descriptions
          size="small"
          items={[
            { label: '健康', children: result.healthy },
            { label: '异常', children: result.unhealthy }
          ]}
        />
      )}
    </AiEditorModal>
  );
}

function NativeCatalogMigration({
  ownership,
  onClose,
  onChanged
}: {
  ownership: CatalogOwnership;
  onClose: () => void;
  onChanged: () => void;
}) {
  const review = useAiRead('native-catalog-migration:' + ownership.owner, getCatalogMigration);
  const write = useNativeWrite();
  const [form] = Form.useForm<{ reason: string }>();
  const data = review.data;
  const confirm = async (rollback: boolean) => {
    const values = await validated(form);
    if (!data || !values) return;
    await write.send(() => changeCatalogOwner(data.revision, values.reason.trim(), rollback), onChanged);
  };
  return (
    <AiEditorModal
      title="目录切换核对"
      width={820}
      onClose={onClose}
      closeLabel="关闭"
      confirmLoading={write.busy}
      footer={
        data && (
          <Space>
            {ownership.owner !== 'JAVA' && (
              <Button disabled={write.busy} onClick={() => void confirm(true)}>
                回退到原目录
              </Button>
            )}
            {ownership.owner !== 'LITELLM' && (
              <Button
                type="primary"
                loading={write.busy}
                disabled={data.issues.length > 0}
                onClick={() => void confirm(false)}
              >
                {ownership.owner === 'FREEZING' ? '继续切换' : '确认切换'}
              </Button>
            )}
          </Space>
        )
      }
    >
      {(review.error || write.failure) && (
        <Alert
          type="error"
          title={review.error ?? write.failure?.message}
          action={<Button onClick={() => void review.refresh()}>重新读取</Button>}
        />
      )}
      {data ? (
        <>
          <Descriptions
            size="small"
            items={[
              { label: '待迁移模型映射', children: Object.keys(data.modelGroups).length },
              { label: '授权条目', children: data.rules.length },
              { label: '现有默认模型', children: data.defaultModel ?? '无' },
              { label: '原生凭证', children: data.credentials.length },
              { label: '部门 Team', children: data.references.teams.length },
              {
                label: '有效会话 Key',
                children: data.references.sessionRoutes.reduce((sum, item) => sum + item.keys, 0)
              },
              { label: '带历史调用的模型', children: data.references.historicalModels.length }
            ]}
          />
          {data.issues.length > 0 && (
            <Alert
              type="warning"
              title="存在待核对项目"
              description={
                <ul>
                  {data.issues.map(issue => (
                    <li key={issue}>{issue}</li>
                  ))}
                </ul>
              }
            />
          )}
          <Table
            size="small"
            rowKey="id"
            dataSource={data.deployments}
            pagination={{ pageSize: 8 }}
            columns={[
              { title: '部署 ID', dataIndex: 'id' },
              { title: '模型组', dataIndex: 'group' },
              { title: '来源', render: (_, row) => sourceLabels[row.source] ?? row.source },
              { title: '凭证', render: (_, row) => row.credential ?? '—' },
              {
                title: '切换处理',
                render: (_, row) => (data.pause.includes(row.id) ? '转为原生暂停' : row.paused ? '已暂停' : '可路由')
              }
            ]}
          />
          <Form form={form} layout="vertical" disabled={write.busy}>
            <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
              <Input.TextArea rows={2} maxLength={500} />
            </Form.Item>
          </Form>
        </>
      ) : (
        <span role="status">正在读取模型与授权清单</span>
      )}
    </AiEditorModal>
  );
}
