import { Alert, Button, Card, Descriptions, Space, Table, Typography } from 'antd';
import { useState } from 'react';
import type {
  AiCapabilities,
  ModelView,
  NativeCostObservationView,
  NativeDiagnosticPreflight,
  NativeRevisionView
} from '@/api/enterprise/aiTypes';
import {
  getAiNativeDiagnosticPreflight,
  getAiNativePrice,
  getAiNativeRevision,
  listAiNativePrices,
  listAiNativeRevisions
} from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';
import AiTable from './AiTable';
import { joinedReasons } from './labels';
import NativeModelCheckEditor from './NativeModelCheckEditor';
import NativeModelRevisionEditor from './NativeModelRevisionEditor';
import NativePriceEditor from './NativePriceEditor';
import { useAiRead } from './useAiRead';

const credentialStates: Record<NativeRevisionView['credentialSourceState'], string> = {
  UNRECONCILED: '凭据来源尚未核对',
  CLOSED: '原凭据操作已关闭',
  ACKNOWLEDGED_ADOPTION_UNVERIFIED: '已收到凭据写入回执，采用情况待核验'
};
const feeLabels = {
  input_cost_per_token: '输入 token',
  output_cost_per_token: '输出 token',
  cache_read_input_token_cost: '缓存读取 token'
};

function NativeRevisionDetail({
  modelId,
  revision,
  onContinue
}: {
  modelId: string;
  revision: string;
  onContinue: (value: NativeRevisionView) => void;
}) {
  const result = useAiRead(`native-mapping:${modelId}:${revision}`, () => getAiNativeRevision(modelId, revision));
  const value = result.data;
  return (
    <Card size="small" title={`LiteLLM 映射 ${revision}`}>
      {result.error && <Alert type="error" title={result.error} />}
      <Button onClick={() => void result.refresh()} disabled={result.loading}>
        刷新映射详情
      </Button>
      {value && (
        <>
          <Descriptions
            column={{ xs: 1, sm: 2 }}
            size="small"
            items={[
              { key: 'provider', label: 'Provider ID', children: value.providerId },
              { key: 'config', label: '固定配置版本', children: value.providerConfigVersion },
              { key: 'credential', label: '原生凭据版本', children: value.credentialVersion ?? '缺失' },
              {
                key: 'source',
                label: '凭据来源核查',
                children: credentialStates[value.credentialSourceState] ?? '未知'
              },
              { key: 'upstream', label: '上游模型', children: value.upstreamModel ?? '缺失' },
              { key: 'alias', label: '上游版本或别名', children: value.upstreamVersionOrAlias ?? '缺失' },
              { key: 'input', label: '输入类型', children: value.inputTypes?.join('、') || '缺失' },
              { key: 'context', label: '上下文 token', children: value.contextTokens ?? '缺失' },
              { key: 'output', label: '最大输出 token', children: value.maxOutputTokens ?? '缺失' },
              { key: 'capabilities', label: '能力', children: value.requiredCapabilities?.join('、') || '无' },
              { key: 'missing', label: '待补字段', children: joinedReasons(value.missingFields) || '无' },
              { key: 'retired', label: '退役时间', children: value.retiredAt ?? '尚未退役' }
            ]}
          />
          <Typography.Paragraph>配置摘要：{value.configDigest}</Typography.Paragraph>
          <Button disabled={!!value.retiredAt} onClick={() => onContinue(value)}>
            继续为新原生映射
          </Button>
        </>
      )}
    </Card>
  );
}

function NativeCostObservation({ value }: { value: NativeCostObservationView }) {
  return (
    <Card size="small" title="原生成本采样">
      <Alert
        type="warning"
        title="原生费用币种和费用冻结尚未核验"
        description="此记录仅为管理通道样本，不能证明全部服务已采用。缺少费项不按零费用处理。"
      />
      <Descriptions
        column={{ xs: 1, sm: 2 }}
        size="small"
        items={[
          { key: 'observed', label: '原生采样时间', children: value.observedAt },
          { key: 'recorded', label: '样本保存时间', children: value.recordedAt },
          { key: 'loaded', label: '目录加载时间', children: value.catalogLoadedAt },
          { key: 'catalog', label: '实际目录', children: `${value.catalogId} / ${value.catalogVersion}` },
          {
            key: 'declaration',
            label: '声明目录核对',
            children: value.catalogDeclarationMatches ? '与声明目录一致' : '与声明目录不一致'
          },
          {
            key: 'rates',
            label: '声明费率核对',
            children: value.declaredRatesMatch ? '与声明费率一致' : '与声明费率不一致'
          },
          { key: 'undeclared', label: '未声明的原生费项', children: value.undeclaredFields.join('、') || '无' },
          { key: 'currency', label: '原生费用币种', children: '未核验' },
          { key: 'freeze', label: '费用冻结', children: '未核验' },
          { key: 'adoption', label: '全部服务采用', children: '未核验' }
        ]}
      />
      <Typography.Paragraph>目录内容摘要：{value.catalogSha256}</Typography.Paragraph>
      <Typography.Paragraph>实际费率摘要：{value.pricingDigest}</Typography.Paragraph>
      <Table
        rowKey="name"
        pagination={false}
        size="small"
        scroll={{ x: 'max-content' }}
        dataSource={Object.entries(value.pricing).map(([name, amount]) => ({ name, amount }))}
        columns={[
          { title: '原生费项', dataIndex: 'name' },
          {
            title: '原生值（币种待核验）',
            key: 'amount',
            render: (_, row) => (
              <pre style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                {typeof row.amount === 'string' ? row.amount : JSON.stringify(row.amount, null, 2)}
              </pre>
            )
          }
        ]}
      />
    </Card>
  );
}

function NativeDiagnosticPreflight({
  modelId,
  priceRevision,
  onOperation
}: {
  modelId: string;
  priceRevision: string;
  onOperation: (id: string) => void;
}) {
  const generation = useEnterpriseStore(state => state.generation);
  const invalidate = useAiAccess();
  const [result, setResult] = useState<{
    generation: number;
    loading: boolean;
    data?: NativeDiagnosticPreflight;
    error?: string;
  }>();
  const current = result?.generation === generation ? result : undefined;
  const refresh = async () => {
    if (!aiSessionCurrent(generation) || current?.loading) return;
    setResult({ generation, loading: true });
    try {
      const data = await getAiNativeDiagnosticPreflight(modelId, priceRevision);
      if (aiSessionCurrent(generation)) setResult({ generation, loading: false, data });
    } catch (failure) {
      if (!aiSessionCurrent(generation)) return;
      if (denied(failure)) invalidate();
      if (aiSessionCurrent(generation)) setResult({ generation, loading: false, error: errorText(failure) });
    }
  };
  return (
    <Card size="small" title="受限诊断前置核对">
      <Alert
        type="info"
        title="只读核对，不执行诊断"
        description="逐容器通道仅对应声明范围，不证明此模型已被全部服务采用；在线检查仍需独立诊断预算、执行器和资格报告。"
      />
      <Button onClick={() => void refresh()} disabled={current?.loading} style={{ marginTop: 8 }}>
        {current?.loading ? '正在核对' : '核对诊断前置条件'}
      </Button>
      {current?.error && <Alert type="error" title={current.error} style={{ marginTop: 8 }} />}
      {current?.data && (
        <>
          <Typography.Paragraph>
            映射 {current.data.modelRevision} · 价格 {current.data.priceRevision} · 核对时间 {current.data.checkedAt}
          </Typography.Paragraph>
          <Typography.Paragraph>
            声明容器进程通道：
            {current.data.workerProjection.state === 'CURRENT_DECLARED_CONFIGURATION_ADOPTED'
              ? `${current.data.workerProjection.declaredContainerProcesses} 个当前匹配，进程内路由、原凭据内容及实际加载价格已核对`
              : current.data.workerProjection.state === 'CURRENT_DECLARED_PRICING_ADOPTED'
                ? `${current.data.workerProjection.declaredContainerProcesses} 个当前匹配，进程内路由及实际加载价格已核对`
                : current.data.workerProjection.state === 'CURRENT_DECLARED_CREDENTIAL_ADOPTED'
                  ? `${current.data.workerProjection.declaredContainerProcesses} 个当前匹配，进程内路由及原凭据内容已核对`
                  : current.data.workerProjection.state === 'CURRENT_DECLARED_MODEL_ADOPTED'
                    ? `${current.data.workerProjection.declaredContainerProcesses} 个当前匹配，进程内路由已采用此模型映射`
                    : current.data.workerProjection.state === 'CURRENT_DECLARED'
                      ? `${current.data.workerProjection.declaredContainerProcesses} 个当前匹配，模型映射仍待核对`
                      : '无法核对'}
          </Typography.Paragraph>
          {current.data.workerProjection.manifestSha256 && (
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: 'fleet',
                  label: '当前声明清单摘要',
                  children: (
                    <Typography.Text code copyable>
                      {current.data.workerProjection.manifestSha256}
                    </Typography.Text>
                  )
                },
                {
                  key: 'trust',
                  label: '采集信任摘要',
                  children: (
                    <Typography.Text code copyable>
                      {current.data.workerProjection.trustSha256}
                    </Typography.Text>
                  )
                },
                {
                  key: 'process',
                  label: '关联进程盘点',
                  children: `${current.data.workerProjection.mapCaptureIds.length} 组 PID 映射 / ${current.data.workerProjection.censusCaptureIds.length} 组签名样本`
                }
              ]}
            />
          )}
          <Typography.Paragraph>
            独立诊断主体：
            {current.data.diagnosticSubject.state === 'CURRENT_SOURCE'
              ? `已核对来源；单次 Key 原定上限 ¥${current.data.diagnosticSubject.maxCheckBudgetCny}`
              : '来源不可用'}
          </Typography.Paragraph>
          {current.data.diagnosticSubject.sourceSha256 && (
            <Descriptions
              size="small"
              column={1}
              items={[
                {
                  key: 'subject',
                  label: '诊断主体来源摘要',
                  children: (
                    <Typography.Text code copyable>
                      {current.data.diagnosticSubject.sourceSha256}
                    </Typography.Text>
                  )
                },
                {
                  key: 'budget',
                  label: '业务预算路径摘要',
                  children: (
                    <Typography.Text code copyable>
                      {current.data.diagnosticSubject.budgetPathSha256}
                    </Typography.Text>
                  )
                }
              ]}
            />
          )}
          <Alert
            type={current.data.state === 'READY' ? 'success' : 'warning'}
            title={current.data.state === 'READY' ? '前置条件已就绪，提交时将再次核对' : '尚不具备在线诊断资格'}
            description={joinedReasons(current.data.blockedReasons)}
          />
          <NativeModelCheckEditor key={current.data.checkedAt} preflight={current.data} onOperation={onOperation} />
        </>
      )}
    </Card>
  );
}

function NativePriceDetail({
  modelId,
  revision,
  onOperation
}: {
  modelId: string;
  revision: string;
  onOperation: (id: string) => void;
}) {
  const result = useAiRead(`native-price:${modelId}:${revision}`, () => getAiNativePrice(modelId, revision));
  const value = result.data;
  return (
    <Card size="small" title={`LiteLLM 价格 ${revision}`}>
      {result.error && <Alert type="error" title={result.error} />}
      <Button onClick={() => void result.refresh()} disabled={result.loading}>
        刷新价格详情
      </Button>
      {value && (
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Alert
            type="info"
            title="价格声明和依据尚未核验"
            description="声明金额不代表原生计费已使用人民币；采样匹配也不授予激活资格。"
          />
          <Descriptions
            column={{ xs: 1, sm: 2 }}
            size="small"
            items={[
              { key: 'mapping', label: '固定映射版本', children: value.modelRevision },
              { key: 'currency', label: '声明币种', children: value.currency },
              { key: 'effective', label: '最早可激活时间', children: value.effectiveAt },
              {
                key: 'catalog',
                label: '声明目录',
                children: `${value.costCatalogId ?? '未知'} / ${value.costCatalogVersion ?? '未知'}`
              },
              {
                key: 'catalogState',
                label: '目录声明状态',
                children: value.costCatalogState === 'DECLARED_UNVERIFIED' ? '已声明，待核验' : '未知'
              },
              {
                key: 'evidence',
                label: '声明依据状态',
                children: value.evidenceStatus === 'PROVIDED_UNVERIFIED' ? '已提供，待核验' : '未知'
              },
              { key: 'missing', label: '待补字段', children: joinedReasons(value.missingFields) || '无' }
            ]}
          />
          <Typography.Paragraph>声明目录摘要：{value.costCatalogDigest ?? '未知'}</Typography.Paragraph>
          <Typography.Paragraph>声明费率摘要：{value.effectiveCostDigest ?? '未知'}</Typography.Paragraph>
          {value.fields.map(field => (
            <Typography.Paragraph key={field.name}>
              {feeLabels[field.name]}：{field.amount} CNY / token · 依据 {field.sourceId}
              {field.zeroPriceReason && ` · 零价说明：${field.zeroPriceReason}`}
            </Typography.Paragraph>
          ))}
          {value.offPeakPricing && (
            <Card size="small" title="声明的分时价格">
              {value.offPeakPricing.fields.map(field => (
                <Typography.Paragraph key={field.name}>
                  {feeLabels[field.name]}：{field.amount} CNY / token · 依据 {field.sourceId}
                  {field.zeroPriceReason && ` · 零价说明：${field.zeroPriceReason}`}
                </Typography.Paragraph>
              ))}
              {value.offPeakPricing.windows.map((window, index) => (
                <Typography.Paragraph key={index}>
                  窗口 {index + 1}：UTC {window.hoursUtc.join('、')} · ISO 星期 {window.weekdays.join('、')}
                  （{value.offPeakPricing?.weekdayTimezone ?? 'UTC'}）
                </Typography.Paragraph>
              ))}
              {!!value.offPeakPricing.offPeakDates?.length && (
                <Typography.Paragraph>
                  全天分时日期：{value.offPeakPricing.offPeakDates.join('、')}
                  （{value.offPeakPricing.weekdayTimezone}）
                </Typography.Paragraph>
              )}
              <Typography.Paragraph>
                时段及日期依据 {value.offPeakPricing.sourceId}；不会自动推断节假日或调休，完整计费仍待核验。
              </Typography.Paragraph>
            </Card>
          )}
          {value.sourceRefs.map(source => (
            <Card size="small" key={source.sourceId} title={`声明依据：${source.title}`}>
              <Typography.Paragraph style={{ whiteSpace: 'pre-wrap' }}>{source.text}</Typography.Paragraph>
              {source.sourceUrl && <Typography.Paragraph>{source.sourceUrl}</Typography.Paragraph>}
              <Typography.Paragraph>
                采集时间 {source.capturedAt} · 来源 ID {source.sourceId}
              </Typography.Paragraph>
            </Card>
          ))}
          {value.nativeCostObservation ? (
            <NativeCostObservation value={value.nativeCostObservation} />
          ) : (
            <Alert
              type="info"
              title="暂无原生成本样本"
              description="原生费用币种、完整费项、费用冻结和全部服务采用均未核验。"
            />
          )}
          <NativeDiagnosticPreflight modelId={modelId} priceRevision={revision} onOperation={onOperation} />
        </Space>
      )}
    </Card>
  );
}

export function NativeModelRevisions({
  model,
  capabilities,
  onSaved
}: {
  model: ModelView;
  capabilities: AiCapabilities;
  onSaved: () => Promise<void>;
}) {
  const modelId = model.id;
  const [editing, setEditing] = useState<NativeRevisionView | null>();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<20 | 50 | 100>(20);
  const [selected, setSelected] = useState<string>();
  const result = useAiRead(`native-mappings:${modelId}:${page}:${pageSize}`, () =>
    listAiNativeRevisions(modelId, { page, pageSize })
  );
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Alert type="info" title="LiteLLM 映射记录" description="凭据写入回执和映射记录不代表全部服务已采用。" />
      <Button onClick={() => setEditing(null)}>新建 LiteLLM 映射</Button>
      {editing !== undefined && (
        <NativeModelRevisionEditor
          model={model}
          revision={editing ?? undefined}
          capabilities={capabilities}
          onClose={() => setEditing(undefined)}
          onSaved={async () => {
            setSelected(undefined);
            await result.refresh();
            await onSaved();
          }}
        />
      )}
      {result.error && <Alert type="error" title={result.error} />}
      <Button onClick={() => void result.refresh()} disabled={result.loading}>
        刷新原生映射
      </Button>
      <AiTable
        data={result.data}
        loading={result.loading}
        rowKey="revision"
        page={page}
        pageSize={pageSize}
        onPage={(next, size) => {
          setPage(next);
          setPageSize(size as 20 | 50 | 100);
          setSelected(undefined);
        }}
        columns={[
          {
            title: '映射版本',
            key: 'revision',
            render: (_, row) => (
              <Button type="link" onClick={() => setSelected(row.revision)}>
                {row.revision}
              </Button>
            )
          },
          { title: 'Provider ID', dataIndex: 'providerId' },
          { title: '配置版本', dataIndex: 'providerConfigVersion' },
          { title: '原生凭据版本', dataIndex: 'credentialVersion', render: v => v ?? '缺失' },
          { title: '上游模型', dataIndex: 'upstreamModel', render: v => v ?? '缺失' },
          {
            title: '凭据来源核查',
            dataIndex: 'credentialSourceState',
            render: (v: NativeRevisionView['credentialSourceState']) => credentialStates[v] ?? '未知'
          }
        ]}
      />
      {selected && (
        <NativeRevisionDetail
          key={`${modelId}:${selected}`}
          modelId={modelId}
          revision={selected}
          onContinue={setEditing}
        />
      )}
    </Space>
  );
}

export function NativeModelPrices({ model, onOperation }: { model: ModelView; onOperation: (id: string) => void }) {
  const modelId = model.id;
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<20 | 50 | 100>(20);
  const [selected, setSelected] = useState<string>();
  const result = useAiRead(`native-prices:${modelId}:${page}:${pageSize}`, () =>
    listAiNativePrices(modelId, { page, pageSize })
  );
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Alert
        type="info"
        title="LiteLLM 价格记录"
        description="价格声明、原生成本样本和费用冻结分别核验；当前记录不代表可激活。"
      />
      <Button onClick={() => setEditing(true)}>登记 LiteLLM 价格候选</Button>
      {editing && (
        <NativePriceEditor
          model={model}
          onClose={() => setEditing(false)}
          onAccepted={value => onOperation(value.operationId)}
        />
      )}
      {result.error && <Alert type="error" title={result.error} />}
      <Button onClick={() => void result.refresh()} disabled={result.loading}>
        刷新原生价格
      </Button>
      <AiTable
        data={result.data}
        loading={result.loading}
        rowKey="revision"
        page={page}
        pageSize={pageSize}
        onPage={(next, size) => {
          setPage(next);
          setPageSize(size as 20 | 50 | 100);
          setSelected(undefined);
        }}
        columns={[
          {
            title: '价格版本',
            key: 'revision',
            render: (_, row) => (
              <Button type="link" onClick={() => setSelected(row.revision)}>
                {row.revision}
              </Button>
            )
          },
          { title: '固定映射版本', dataIndex: 'modelRevision' },
          { title: '声明币种', dataIndex: 'currency' },
          { title: '最早可激活时间', dataIndex: 'effectiveAt' },
          {
            title: '原生成本采样',
            key: 'sample',
            render: (_, row) =>
              row.nativeCostObservation ? `已采样 ${row.nativeCostObservation.observedAt}` : '暂无样本'
          }
        ]}
      />
      {selected && (
        <NativePriceDetail
          key={`${modelId}:${selected}`}
          modelId={modelId}
          revision={selected}
          onOperation={onOperation}
        />
      )}
    </Space>
  );
}
