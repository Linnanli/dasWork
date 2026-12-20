import { history, useLocation } from '@umijs/max';
import { Alert, Button, Descriptions, Form, Input, Space, Table, Tabs, Typography } from 'antd';
import { useState } from 'react';
import { getAiDefaultModel } from '@/api/enterprise/ai';
import {
  changeCatalogOwner,
  getCatalogMigration,
  listNativeCredentials,
  listNativeDeployments,
  type CatalogOwnership,
  type NativeCredential,
  type NativeDeployment
} from '@/api/enterprise/nativeCatalog';
import AiEditorModal from './AiEditorModal';
import { sourceLabels, validated } from './catalogForm';
import { CatalogPriceEditor, CatalogRetryEditor, CatalogStorageEditor } from './CatalogSettingsEditor';
import DefaultEditor from './DefaultEditor';
import { NativeCredentialEditor } from './NativeAddCredential';
import NativeAddDeployment from './NativeAddDeployment';
import { NativeCatalogAction, NativeDeploymentEditor, useNativeWrite, type NativeAction } from './NativeCatalogEditors';
import { CredentialList, DeploymentDetail, DeploymentList } from './NativeCatalogLists';
import NativeGrantEditor from './NativeGrantEditor';
import NativeHealth, { useCatalogHealth } from './NativeHealth';
import OperationDetail from './OperationDetail';
import { useAiRead } from './useAiRead';

type Modal =
  | { view: 'add-deployment' }
  | { view: 'deployment'; row: NativeDeployment }
  | { view: 'credential'; row?: NativeCredential; deployment?: NativeDeployment }
  | { view: 'health'; rows: NativeDeployment[]; batch: boolean }
  | { view: 'detail'; row: NativeDeployment }
  | { view: 'credential-detail'; row: NativeCredential }
  | { view: 'retry'; id?: string }
  | { view: 'action'; action: NativeAction }
  | { view: 'storage' | 'price' | 'default' | 'migration' | 'grants' };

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
  const [target, setTarget] = useState<{ tab: string; name: string; version: number }>();
  const follow = (tab: string, name: string) => {
    setModal(undefined);
    setTarget(previous => ({ tab, name, version: (previous?.version ?? 0) + 1 }));
    changeRoute('tab', tab);
  };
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
    void health.refresh();
  };
  const deploymentRows = deployments.data?.items ?? [];
  const credentialRows = credentials.data?.items ?? [];
  const health = useCatalogHealth(active, deploymentRows);
  const defaultOptions = new Map<string, { value: string; label: string; disabled: boolean }>();
  for (const row of deploymentRows) {
    const id = row.enterpriseGroupId;
    if (!id || (!row.paused && defaultOptions.get(id)?.disabled === false)) continue;
    if (!defaultOptions.has(id) || !row.paused)
      defaultOptions.set(id, { value: id, label: row.group, disabled: row.paused });
  }
  const check = (rows: NativeDeployment[], batch: boolean) => setModal({ view: 'health', rows, batch });
  const deploymentActions = (row: NativeDeployment) => (
    <Space wrap>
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
      <Button type="link" onClick={() => check([row], false)}>
        健康检查
      </Button>
      <Button type="link" onClick={() => setModal({ view: 'retry', id: row.id })}>
        重试设置
      </Button>
      <Button type="link" onClick={() => setModal({ view: 'action', action: { type: 'routing', deployment: row } })}>
        {row.paused ? '恢复' : '暂停'}
      </Button>
      <Button type="link" onClick={() => setModal({ view: 'credential', deployment: row })}>
        另存凭证
      </Button>
      {row.source === 'DB' && (
        <Button
          type="link"
          danger
          onClick={() => setModal({ view: 'action', action: { type: 'deleteDeployment', deployment: row } })}
        >
          删除
        </Button>
      )}
    </Space>
  );
  const credentialActions = (row: NativeCredential) =>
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
              action: { type: 'deleteCredential', entry: row }
            })
          }
        >
          删除
        </Button>
      </Space>
    ) : (
      <Typography.Text type="secondary">配置文件维护</Typography.Text>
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
                  <DeploymentList
                    key={target?.tab === 'models' ? target.version : 'all'}
                    initialCredential={target?.tab === 'models' ? target.name : undefined}
                    rows={deploymentRows}
                    error={deployments.error}
                    loading={deployments.loading}
                    health={health}
                    check={check}
                    onLink={name => follow('credentials', name)}
                    actions={deploymentActions}
                    onDetail={row => setModal({ view: 'detail', row })}
                    toolbar={
                      <>
                        <Button type="primary" onClick={() => setModal({ view: 'add-deployment' })}>
                          添加部署
                        </Button>
                        <Button onClick={() => setModal({ view: 'grants' })}>模型授权</Button>
                        <Button onClick={() => setModal({ view: 'default' })}>企业默认模型</Button>
                        {ownership.manageGateway && (
                          <Button onClick={() => setModal({ view: 'retry' })}>全局重试</Button>
                        )}
                        {ownership.manageGateway && (
                          <Button onClick={() => setModal({ view: 'price' })}>价格来源</Button>
                        )}
                        {ownership.manageGateway && (
                          <Button onClick={() => setModal({ view: 'storage' })}>模型存储设置</Button>
                        )}
                        {ownership.manageGateway && ownership.hasMigration && (
                          <Button onClick={() => setModal({ view: 'migration' })}>目录切换记录</Button>
                        )}
                        <Button onClick={refresh}>刷新</Button>
                      </>
                    }
                  />
                )
              },
              {
                key: 'credentials',
                label: '凭证',
                children: (
                  <CredentialList
                    key={target?.tab === 'credentials' ? target.version : 'all'}
                    initialCredential={target?.tab === 'credentials' ? target.name : undefined}
                    rows={credentialRows}
                    error={credentials.error}
                    loading={credentials.loading}
                    onLink={name => follow('models', name)}
                    actions={credentialActions}
                    onDetail={row => setModal({ view: 'credential-detail', row })}
                    toolbar={
                      <>
                        <Button type="primary" onClick={() => setModal({ view: 'credential' })}>
                          添加凭证
                        </Button>
                        <Button onClick={refresh}>刷新</Button>
                      </>
                    }
                  />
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
          onChanged={() => {
            health.invalidate([modal.row.id]);
            refresh();
          }}
          onClose={close}
        />
      )}
      {modal?.view === 'credential' && (
        <NativeCredentialEditor
          entry={modal.row}
          deployment={modal.deployment}
          onChanged={() => {
            if (modal.row) health.invalidate(modal.row.deployments);
            refresh();
          }}
          onClose={close}
        />
      )}
      {modal?.view === 'action' && <NativeCatalogAction action={modal.action} onChanged={refresh} onClose={close} />}
      {modal?.view === 'health' && (
        <NativeHealth rows={modal.rows} batch={modal.batch} health={health} onClose={close} />
      )}
      {modal?.view === 'storage' && <CatalogStorageEditor onClose={close} />}
      {modal?.view === 'detail' && (
        <DeploymentDetail row={modal.row} actions={deploymentActions(modal.row)} onClose={close} />
      )}
      {modal?.view === 'credential-detail' && (
        <AiEditorModal title="凭证详情" closeLabel="关闭" onClose={close} footer={credentialActions(modal.row)}>
          <Descriptions
            size="small"
            column={1}
            items={[
              { label: '凭证名称', children: <Typography.Text copyable>{modal.row.credential.name}</Typography.Text> },
              { label: '显示名称', children: modal.row.credential.displayName || '—' },
              { label: '供应商', children: modal.row.credential.provider ?? '—' },
              { label: '来源', children: sourceLabels[modal.row.credential.source] },
              { label: '已配置字段', children: modal.row.credential.fields.join('、') || '—' },
              {
                label: '关联部署',
                children: modal.row.deployments.length ? (
                  <Button type="link" onClick={() => follow('models', modal.row.credential.name)}>
                    查看 {modal.row.deployments.length} 个部署
                  </Button>
                ) : (
                  '无'
                )
              }
            ]}
          />
        </AiEditorModal>
      )}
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
