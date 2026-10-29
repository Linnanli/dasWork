import { Alert, Button, Card, Descriptions, Space, Tabs, Typography } from 'antd';
import { useState } from 'react';
import type { AiCapabilities, ModelView, NativeModelCheckFacts, SubjectType } from '@/api/enterprise/aiTypes';
import { getAiModel, listAiNativeModelChecks, listAiOperations } from '@/api/enterprise/ai';
import type { ModelEditMode } from './ModelEditor';
import AiTable from './AiTable';
import { joinedReasons, reasonText } from './labels';
import NativeModelActivationEditor from './NativeModelActivationEditor';
import { NativeModelPrices, NativeModelRevisions } from './NativeModelCatalog';
import { useAiRead } from './useAiRead';

export default function ModelDetail({
  modelId,
  capabilities,
  subjectType = 'ENTERPRISE',
  subjectId = '1',
  onBack,
  onEdit,
  onOperation
}: {
  modelId: string;
  capabilities: AiCapabilities;
  subjectType?: SubjectType;
  subjectId?: string;
  onBack: () => void;
  onEdit: (mode: ModelEditMode, model: ModelView) => void;
  onOperation: (id: string) => void;
}) {
  const [tab, setTab] = useState('native-revisions');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [activation, setActivation] = useState<NativeModelCheckFacts>();
  const [rollback, setRollback] = useState(false);
  const model = useAiRead(`model:${modelId}:${subjectType}:${subjectId}`, () =>
    getAiModel(modelId, { subjectType, subjectId })
  );
  const operations = useAiRead(`model-operations:${modelId}:${tab}:${page}:${size}`, async () =>
    tab === 'operations' ? listAiOperations('models', modelId, { page, pageSize: size as 20 | 50 | 100 }) : undefined
  );
  const checks = useAiRead(`native-model-checks:${modelId}:${tab}:${page}:${size}`, async () =>
    tab === 'native-checks' ? listAiNativeModelChecks(modelId, { page, pageSize: size as 20 | 50 | 100 }) : undefined
  );
  const value = model.data;
  const onPage = (next: number, pageSize: number) => {
    setPage(next);
    setSize(pageSize);
  };
  return (
    <Card title="模型详情" extra={<Button onClick={onBack}>返回列表</Button>} loading={model.loading}>
      {model.error && (
        <Alert type="error" title={model.error} description="对象不存在时保留当前路径，请返回列表核对。" />
      )}
      {value && (
        <>
          <Typography.Title level={4}>
            {value.displayName} · {value.id}
          </Typography.Title>
          <Typography.Paragraph>
            别名 {value.alias} · 当前版本 {value.version} · {value.description}
          </Typography.Paragraph>
          <Space wrap style={{ marginBottom: 16 }}>
            <Button onClick={() => onEdit('DISPLAY', value)}>编辑展示信息</Button>
            <Button onClick={() => onEdit('DISABLE', value)}>停用模型</Button>
            <Button
              onClick={() => {
                setTab('native-prices');
                setPage(1);
                setSize(20);
              }}
            >
              选择价格并检查
            </Button>
            <Button
              onClick={() => {
                setTab('native-checks');
                setPage(1);
                setSize(20);
              }}
            >
              启用或切换映射
            </Button>
            <Button disabled title="在线资格尚未接入">
              设为默认
            </Button>
          </Space>
          <Card size="small" title="配置状态">
            <Descriptions
              size="small"
              column={{ xs: 1, sm: 2 }}
              items={[
                { key: 'business', label: '业务状态', children: reasonText(value.configuration.businessState) },
                { key: 'enabled', label: '接单开关', children: value.enabled ? '已启用' : '未启用' },
                {
                  key: 'active',
                  label: '活动映射 / 价格',
                  children: value.active ? `${value.active.revision} / ${value.active.priceRevision}` : '无活动绑定'
                },
                {
                  key: 'candidate',
                  label: '候选映射 / 检查',
                  children: value.candidate
                    ? `${value.candidate.revision} / ${value.candidate.checkStatus ?? '尚未检查'}`
                    : '无候选'
                },
                { key: 'sync', label: '发布同步状态', children: reasonText(value.configuration.syncState) },
                { key: 'default', label: '企业默认', children: value.isDefault ? '是（默认不授予权限）' : '否' }
              ]}
            />
            <Typography.Paragraph>{joinedReasons(value.configuration.blockedReasons)}</Typography.Paragraph>
          </Card>
          <Card size="small" title="服务可用性" style={{ marginTop: 12 }}>
            <Typography.Paragraph>
              {value.availability.stale ? '未知 / 样本已过期' : reasonText(value.availability.state)} · 观测时间{' '}
              {value.availability.observedAt ?? '尚无观测'}
            </Typography.Paragraph>
            <Typography.Paragraph>{joinedReasons(value.availability.reasonCodes)}</Typography.Paragraph>
          </Card>
          <Card size="small" title="有效授权" style={{ marginTop: 12 }}>
            <Typography.Paragraph>
              主体 {value.authorization.subjectType}/{value.authorization.subjectId} · policyEpoch{' '}
              {value.authorization.policyEpoch} · {reasonText(value.authorization.state)}
            </Typography.Paragraph>
            <Typography.Paragraph>
              {joinedReasons(value.authorization.reasons)} · 截至 {value.authorization.asOf}
            </Typography.Paragraph>
          </Card>
          <Tabs
            style={{ marginTop: 16 }}
            activeKey={tab}
            onChange={next => {
              setTab(next);
              setPage(1);
              setSize(20);
            }}
            items={[
              {
                key: 'native-revisions',
                label: 'LiteLLM 映射',
                children: tab === 'native-revisions' && (
                  <NativeModelRevisions
                    key={modelId}
                    model={value}
                    capabilities={capabilities}
                    onSaved={model.refresh}
                  />
                )
              },
              {
                key: 'native-prices',
                label: 'LiteLLM 价格',
                children: tab === 'native-prices' && (
                  <NativeModelPrices key={modelId} model={value} onOperation={onOperation} />
                )
              },
              {
                key: 'native-checks',
                label: 'LiteLLM 原始检查记录',
                children: tab === 'native-checks' && (
                  <>
                    <Typography.Paragraph type="secondary">
                      此处记录原始检查意图和调用占用；操作状态不代表检查通过或费用已结清。
                    </Typography.Paragraph>
                    {checks.error && <Alert type="error" title={checks.error} />}
                    <AiTable
                      data={checks.data}
                      rowKey="checkId"
                      page={page}
                      pageSize={size}
                      onPage={onPage}
                      columns={[
                        { title: '检查编号', dataIndex: 'checkId' },
                        {
                          title: '原操作',
                          key: 'operationId',
                          render: (_, row) => (
                            <Button type="link" onClick={() => onOperation(row.operationId)}>
                              {row.operationId}
                            </Button>
                          )
                        },
                        {
                          title: '映射 / 价格版本',
                          key: 'revisions',
                          render: (_, row) => `${row.modelRevision} / ${row.priceRevision}`
                        },
                        { title: '操作状态', dataIndex: 'state' },
                        { title: 'Key 状态', dataIndex: 'keyState' },
                        {
                          title: '调用占用',
                          key: 'calls',
                          render: (_, row) => `${row.callClaims.length} / ${row.maxCalls}`
                        },
                        { title: 'Key 到期', dataIndex: 'expiresAt' },
                        {
                          title: '激活',
                          key: 'activate',
                          render: (_, row) => (
                            <Space>
                              <Button
                                type="link"
                                disabled={
                                  row.state !== 'SUCCEEDED' ||
                                  row.functionalResult?.state !== 'PASSED' ||
                                  !row.functionalResult.runtimeClosed
                                }
                                onClick={() => {
                                  setRollback(false);
                                  setActivation(row);
                                }}
                              >
                                预览激活
                              </Button>
                              <Button
                                type="link"
                                disabled={
                                  row.state !== 'SUCCEEDED' ||
                                  row.functionalResult?.state !== 'PASSED' ||
                                  !row.functionalResult.runtimeClosed
                                }
                                onClick={() => {
                                  setRollback(true);
                                  setActivation(row);
                                }}
                              >
                                回退到此版本
                              </Button>
                            </Space>
                          )
                        }
                      ]}
                    />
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
          {activation && (
            <NativeModelActivationEditor
              key={`${activation.checkId}:${rollback}`}
              check={activation}
              expectedVersion={value.version}
              rollback={rollback}
              onClose={() => setActivation(undefined)}
              onOperation={onOperation}
            />
          )}
        </>
      )}
    </Card>
  );
}
