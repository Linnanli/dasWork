import { Alert, Button, Card, Descriptions, Space, Tabs, Typography } from 'antd';
import { useState } from 'react';
import type { AiCapabilities, ProviderView } from '@/api/enterprise/aiTypes';
import {
  getAiProvider,
  listAiModels,
  listAiOperations,
  listAiProviderConfigs,
  listAiNativeRevisions
} from '@/api/enterprise/ai';
import type { ProviderEditMode } from './ProviderEditor';
import AiTable from './AiTable';
import { providerStates } from './labels';
import NativeCredentialVersions from './NativeCredentialVersions';
import NativeProviderEnableEditor from './NativeProviderEnableEditor';
import { useAiRead } from './useAiRead';

function BoundModel({ modelId }: { modelId: string }) {
  const [page, setPage] = useState(1);
  const revisions = useAiRead(`provider-model:${modelId}:${page}`, () =>
    listAiNativeRevisions(modelId, { page, pageSize: 20 })
  );
  return (
    <>
      <Typography.Paragraph>模型 {modelId} 的固定绑定</Typography.Paragraph>
      {revisions.error && <Alert type="error" title={revisions.error} />}
      <AiTable
        data={revisions.data}
        rowKey="revision"
        page={page}
        loading={revisions.loading}
        onPage={setPage}
        columns={[
          { title: '映射', dataIndex: 'revision' },
          { title: 'Provider ID', dataIndex: 'providerId' },
          { title: '配置版本', dataIndex: 'providerConfigVersion' },
          { title: '凭据版本', dataIndex: 'credentialVersion', render: value => value ?? '未配置' },
          { title: '退役时间', dataIndex: 'retiredAt', render: value => value ?? '尚未退役' }
        ]}
      />
    </>
  );
}
export default function ProviderDetail({
  providerId,
  capabilities,
  onBack,
  onEdit,
  onOperation
}: {
  providerId: string;
  capabilities: AiCapabilities;
  onBack: () => void;
  onEdit: (mode: ProviderEditMode, value: ProviderView) => void;
  onOperation: (id: string) => void;
}) {
  const [tab, setTab] = useState('configs');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [modelId, setModelId] = useState<string>();
  const [enabling, setEnabling] = useState(false);
  const provider = useAiRead('provider:' + providerId, () => getAiProvider(providerId));
  const configs = useAiRead(`configs:${providerId}:${page}:${size}:${tab}`, async () =>
    tab === 'configs' ? listAiProviderConfigs(providerId, { page, pageSize: size as 20 | 50 | 100 }) : undefined
  );
  const models = useAiRead(`provider-models:${providerId}:${page}:${size}:${tab}`, async () =>
    tab === 'models' ? listAiModels({ providerId, page, pageSize: size as 20 | 50 | 100 }) : undefined
  );
  const operations = useAiRead(`provider-operations:${providerId}:${page}:${size}:${tab}`, async () =>
    tab === 'operations'
      ? listAiOperations('providers', providerId, { page, pageSize: size as 20 | 50 | 100 })
      : undefined
  );
  const value = provider.data;
  const onPage = (next: number, pageSize: number) => {
    setPage(next);
    setSize(pageSize);
    setModelId(undefined);
  };
  return (
    <Card title="Provider 详情" extra={<Button onClick={onBack}>返回列表</Button>} loading={provider.loading}>
      {provider.error && (
        <Alert type="error" title={provider.error} description="对象不存在时保留当前路径，请返回列表核对。" />
      )}
      {value && (
        <>
          <Descriptions
            bordered
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              { key: 'name', label: '名称', children: value.name },
              { key: 'id', label: 'ID', children: value.id },
              { key: 'state', label: '状态', children: providerStates[value.state] },
              { key: 'version', label: '当前版本', children: value.version },
              {
                key: 'protocol',
                label: '协议',
                children:
                  capabilities.protocolProfiles.find(item => item.id === value.protocolProfileId)?.label ??
                  value.protocolProfileId
              },
              { key: 'config', label: '当前配置版本', children: value.providerConfigVersion },
              { key: 'endpoint', label: '服务地址', children: value.endpoint },
              { key: 'secret', label: '凭据状态', children: value.credentialSummary.maskedLabel },
              { key: 'secretTime', label: '凭据更新时间', children: value.credentialSummary.updatedAt ?? '尚未配置' },
              {
                key: 'secretFields',
                label: '已配置字段',
                children: value.credentialSummary.fieldNames.join('、') || '无'
              }
            ]}
          />
          <Typography.Paragraph style={{ marginTop: 16 }}>
            更换当前配置或凭据不会改变已有模型映射；下面展示原生凭据版本和模型绑定。
          </Typography.Paragraph>
          <Space wrap style={{ marginBottom: 16 }}>
            <Button disabled={value.state === 'ARCHIVED'} onClick={() => onEdit('CONFIG', value)}>
              编辑配置
            </Button>
            <Button disabled={!['DRAFT', 'DISABLED'].includes(value.state)} onClick={() => setEnabling(true)}>
              启用 Provider
            </Button>
            <Button disabled={value.state === 'ARCHIVED'} onClick={() => onEdit('DISABLE', value)}>
              停用 Provider
            </Button>
            <Button danger disabled={value.state === 'ARCHIVED'} onClick={() => onEdit('ARCHIVE', value)}>
              删除 Provider（保留历史）
            </Button>
          </Space>
          {enabling && (
            <NativeProviderEnableEditor
              provider={value}
              onClose={() => setEnabling(false)}
              onSaved={provider.refresh}
            />
          )}
          <Tabs
            activeKey={tab}
            onChange={next => {
              setTab(next);
              setPage(1);
              setSize(20);
              setModelId(undefined);
            }}
            items={[
              {
                key: 'configs',
                label: '配置版本',
                children: tab === 'configs' && (
                  <>
                    {configs.error && <Alert type="error" title={configs.error} />}
                    <AiTable
                      data={configs.data}
                      rowKey="revision"
                      page={page}
                      pageSize={size}
                      onPage={onPage}
                      columns={[
                        { title: '配置版本', dataIndex: 'revision' },
                        { title: '协议', dataIndex: 'protocolProfileId' },
                        { title: '服务地址', dataIndex: 'endpoint' },
                        { title: '创建时间', dataIndex: 'createdAt' }
                      ]}
                    />
                  </>
                )
              },
              {
                key: 'native-credentials',
                label: 'LiteLLM 凭据',
                children: tab === 'native-credentials' && (
                  <NativeCredentialVersions
                    providerId={providerId}
                    provider={value}
                    capabilities={capabilities}
                    onOperation={onOperation}
                    onChanged={provider.refresh}
                  />
                )
              },
              {
                key: 'models',
                label: '关联模型及固定绑定',
                children: tab === 'models' && (
                  <>
                    {models.error && <Alert type="error" title={models.error} />}
                    <AiTable
                      data={models.data}
                      rowKey="id"
                      page={page}
                      pageSize={size}
                      onPage={onPage}
                      columns={[
                        {
                          title: '模型',
                          key: 'model',
                          render: (_, row) => (
                            <Button type="link" onClick={() => setModelId(row.id)}>
                              {row.displayName}
                            </Button>
                          )
                        },
                        { title: '模型 ID', dataIndex: 'id' },
                        { title: '活動映射', key: 'active', render: (_, row) => row.active?.revision ?? '无' },
                        { title: '候选映射', key: 'candidate', render: (_, row) => row.candidate?.revision ?? '无' }
                      ]}
                    />
                    {modelId && <BoundModel key={modelId} modelId={modelId} />}
                  </>
                )
              },
              {
                key: 'operations',
                label: '操作记录',
                children: tab === 'operations' && (
                  <>
                    {operations.error && <Alert type="error" title={operations.error} />}
                    <AiTable
                      data={operations.data}
                      rowKey="id"
                      page={page}
                      pageSize={size}
                      onPage={onPage}
                      columns={[
                        {
                          title: '操作编号',
                          key: 'id',
                          render: (_, row) => (
                            <Button type="link" onClick={() => onOperation(row.id)}>
                              {row.id}
                            </Button>
                          )
                        },
                        { title: '类型', dataIndex: 'kind' },
                        { title: '状态', dataIndex: 'state' },
                        { title: '清理', dataIndex: 'cleanupState' },
                        { title: '更新时间', dataIndex: 'updatedAt' }
                      ]}
                    />
                  </>
                )
              }
            ]}
          />
        </>
      )}
    </Card>
  );
}
