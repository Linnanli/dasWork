import { Alert, Button, Card, Descriptions, Space, Tabs, Typography } from 'antd';
import { useState } from 'react';
import type { AiCapabilities, ModelView, RevisionView, SubjectType } from '@/api/enterprise/aiTypes';
import {
  getAiModel,
  getAiPrice,
  getAiRevision,
  listAiNativeModelChecks,
  listAiOperations,
  listAiPrices,
  listAiRevisions
} from '@/api/enterprise/ai';
import type { ModelEditMode } from './ModelEditor';
import AiTable from './AiTable';
import { joinedReasons, priceCodes, reasonText } from './labels';
import { NativeModelPrices, NativeModelRevisions } from './NativeModelCatalog';
import { useAiRead } from './useAiRead';

function RevisionDetail({
  modelId,
  revision,
  onContinue,
  onPrice,
  onRetire
}: {
  modelId: string;
  revision: string;
  onContinue: (value: RevisionView) => void;
  onPrice: (revision: string) => void;
  onRetire: (revision: RevisionView) => void;
}) {
  const result = useAiRead(`mapping:${modelId}:${revision}`, () => getAiRevision(modelId, revision));
  const value = result.data;
  return (
    <Card size="small" title={`不可变映射 ${revision}`} style={{ marginTop: 16 }}>
      {result.error && <Alert type="error" title={result.error} />}
      {value && (
        <>
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              { key: 'provider', label: 'Provider ID', children: value.providerId },
              { key: 'config', label: '固定配置版本', children: value.providerConfigVersion },
              { key: 'secret', label: '固定凭据版本', children: value.credentialVersion ?? '缺失' },
              { key: 'upstream', label: '上游模型', children: value.upstreamModel ?? '缺失' },
              { key: 'upstreamVersion', label: '上游版本或别名', children: value.upstreamVersionOrAlias ?? '缺失' },
              { key: 'inputs', label: '输入类型', children: value.inputTypes?.join('、') || '缺失' },
              { key: 'context', label: '上下文 token', children: value.contextTokens ?? '缺失' },
              { key: 'output', label: '最大输出 token', children: value.maxOutputTokens ?? '缺失' },
              { key: 'caps', label: '能力', children: value.requiredCapabilities?.join('、') || '无' },
              { key: 'retired', label: '退役时间', children: value.retiredAt ?? '尚未退役' }
            ]}
          />
          <Typography.Paragraph>
            待补字段：{value.missingFields.join('、') || '无'}。摘要：{value.configDigest}
          </Typography.Paragraph>
          <Space>
            <Button onClick={() => onContinue(value)}>继续编辑为新映射</Button>
            <Button disabled={!!value.retiredAt} onClick={() => onPrice(value.revision)}>
              为此映射追加价格
            </Button>
            <Button danger disabled={!!value.retiredAt} onClick={() => onRetire(value)}>
              退役此映射
            </Button>
          </Space>
        </>
      )}
    </Card>
  );
}
function PriceDetail({ modelId, revision }: { modelId: string; revision: string }) {
  const result = useAiRead(`price:${modelId}:${revision}`, () => getAiPrice(modelId, revision));
  const value = result.data;
  return (
    <Card size="small" title={`不可变价格 ${revision}`} style={{ marginTop: 16 }}>
      {result.error && <Alert type="error" title={result.error} />}
      {value && (
        <>
          <Descriptions
            column={{ xs: 1, sm: 2 }}
            size="small"
            items={[
              { key: 'mapping', label: '映射版本', children: value.modelRevision },
              { key: 'currency', label: '币种', children: value.currency },
              { key: 'effective', label: '最早可激活时间', children: value.effectiveAt },
              {
                key: 'upper',
                label: '计费上界规则',
                children: value.upperBoundProfileId
                  ? `${value.upperBoundProfileId} v${value.upperBoundProfileVersion}`
                  : '缺失'
              },
              { key: 'round', label: '舍入规则', children: value.roundingProfile },
              { key: 'missing', label: '待补字段', children: value.missingFields.join('、') || '无' }
            ]}
          />
          {value.items.map(item => (
            <Typography.Paragraph key={item.code}>
              {priceCodes[item.code] ?? item.code}：
              {item.applicability === 'APPLICABLE'
                ? `${item.unitPrice} ${value.currency} / ${item.unitSize.toLocaleString()} token`
                : `不适用；依据：${item.notApplicableReason}`}
            </Typography.Paragraph>
          ))}
          {value.sourceRefs.map(source => (
            <Card size="small" key={source.sourceId} title={source.title} style={{ marginTop: 8 }}>
              <Typography.Paragraph style={{ whiteSpace: 'pre-wrap' }}>{source.text}</Typography.Paragraph>
              {source.sourceUrl && (
                <Typography.Link href={source.sourceUrl} target="_blank" rel="noreferrer">
                  查看来源
                </Typography.Link>
              )}
              <Typography.Paragraph>
                采集时间 {source.capturedAt} · 来源 ID {source.sourceId}
              </Typography.Paragraph>
            </Card>
          ))}
        </>
      )}
    </Card>
  );
}
export default function ModelDetail({
  modelId,
  capabilities,
  subjectType = 'ENTERPRISE',
  subjectId = '1',
  onBack,
  onEdit,
  onPrice,
  onRetire,
  onOperation
}: {
  modelId: string;
  capabilities: AiCapabilities;
  subjectType?: SubjectType;
  subjectId?: string;
  onBack: () => void;
  onEdit: (mode: ModelEditMode, model: ModelView, revision?: RevisionView) => void;
  onPrice: (model: ModelView, revision?: string) => void;
  onRetire: (model: ModelView, revision: RevisionView) => void;
  onOperation: (id: string) => void;
}) {
  const [tab, setTab] = useState('revisions');
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(20);
  const [revision, setRevision] = useState<string>();
  const [price, setPrice] = useState<string>();
  const model = useAiRead(`model:${modelId}:${subjectType}:${subjectId}`, () =>
    getAiModel(modelId, { subjectType, subjectId })
  );
  const mappings = useAiRead(`mappings:${modelId}:${tab}:${page}:${size}`, async () =>
    tab === 'revisions' ? listAiRevisions(modelId, { page, pageSize: size as 20 | 50 | 100 }) : undefined
  );
  const prices = useAiRead(`prices:${modelId}:${tab}:${page}:${size}`, async () =>
    tab === 'prices' ? listAiPrices(modelId, { page, pageSize: size as 20 | 50 | 100 }) : undefined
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
    setRevision(undefined);
    setPrice(undefined);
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
            <Button onClick={() => onEdit('REVISION', value)}>新建映射</Button>
            <Button onClick={() => onPrice(value)}>追加价格</Button>
            <Button onClick={() => onEdit('DISABLE', value)}>停用模型</Button>
            <Button disabled title={joinedReasons(capabilities.readiness.blockedReasons)}>
              执行检查
            </Button>
            <Button disabled title={joinedReasons(capabilities.readiness.blockedReasons)}>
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
              setRevision(undefined);
              setPrice(undefined);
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
                key: 'revisions',
                label: '映射版本',
                children: tab === 'revisions' && (
                  <>
                    {mappings.error && <Alert type="error" title={mappings.error} />}
                    <AiTable
                      data={mappings.data}
                      rowKey="revision"
                      page={page}
                      pageSize={size}
                      onPage={onPage}
                      columns={[
                        {
                          title: '映射版本',
                          key: 'revision',
                          render: (_, row) => (
                            <Button type="link" onClick={() => setRevision(row.revision)}>
                              {row.revision}
                            </Button>
                          )
                        },
                        { title: 'Provider ID', dataIndex: 'providerId' },
                        { title: '配置版本', dataIndex: 'providerConfigVersion' },
                        { title: '凭据版本', dataIndex: 'credentialVersion', render: version => version ?? '缺失' },
                        { title: '上游模型', dataIndex: 'upstreamModel', render: upstream => upstream ?? '缺失' },
                        { title: '待补字段', dataIndex: 'missingFields', render: fields => fields.join('、') || '无' }
                      ]}
                    />
                    {revision && (
                      <RevisionDetail
                        key={revision}
                        modelId={modelId}
                        revision={revision}
                        onContinue={item => onEdit('REVISION', value, item)}
                        onPrice={item => onPrice(value, item)}
                        onRetire={item => onRetire(value, item)}
                      />
                    )}
                  </>
                )
              },
              {
                key: 'prices',
                label: '价格版本',
                children: tab === 'prices' && (
                  <>
                    {prices.error && <Alert type="error" title={prices.error} />}
                    <AiTable
                      data={prices.data}
                      rowKey="revision"
                      page={page}
                      pageSize={size}
                      onPage={onPage}
                      columns={[
                        {
                          title: '价格版本',
                          key: 'revision',
                          render: (_, row) => (
                            <Button type="link" onClick={() => setPrice(row.revision)}>
                              {row.revision}
                            </Button>
                          )
                        },
                        { title: '映射版本', dataIndex: 'modelRevision' },
                        { title: '币种', dataIndex: 'currency' },
                        { title: '最早可激活时间', dataIndex: 'effectiveAt' },
                        { title: '待补字段', dataIndex: 'missingFields', render: fields => fields.join('、') || '无' }
                      ]}
                    />
                    {price && <PriceDetail key={price} modelId={modelId} revision={price} />}
                  </>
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
                        { title: '映射 / 价格版本', key: 'revisions', render: (_, row) => `${row.modelRevision} / ${row.priceRevision}` },
                        { title: '操作状态', dataIndex: 'state' },
                        { title: 'Key 状态', dataIndex: 'keyState' },
                        { title: '调用占用', key: 'calls', render: (_, row) => `${row.callClaims.length} / ${row.maxCalls}` },
                        { title: 'Key 到期', dataIndex: 'expiresAt' }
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
        </>
      )}
    </Card>
  );
}
