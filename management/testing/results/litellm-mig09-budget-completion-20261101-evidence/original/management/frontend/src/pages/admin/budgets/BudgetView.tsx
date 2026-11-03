import { Alert, Card, Descriptions, Space, Tag, Typography } from 'antd';
import type { BudgetLayer, CurrentBudgetView } from '@/api/enterprise/budgets';
import { budgetSyncLabel } from './BudgetManagement';
import './budgets.less';

const status: Record<string, string> = {
  OBSERVED: '已读取原生来源', UNVERIFIED: '未核验', UNKNOWN: '未知', PARTIAL: '部分来源已读取',
  CONFLICT: '来源冲突', UNCONFIRMED: '未确认', SOURCE_UNAVAILABLE: '来源未提供',
  NOT_AUTHORIZED: '无权查看', CYCLE_UNVERIFIED: '周期未核验', NOT_INTEGRATED: '未接入', UNAVAILABLE: '不可用',
  RESTRICTED: '受限', ENTERPRISE: '企业', ANCESTOR_DEPARTMENT: '祖先部门', DIRECT_DEPARTMENT: '直接部门', USER: '员工',
  ORGANIZATION_COUNTER: '企业原生计数器', GLOBAL_USER_COUNTER: '员工原生计数器'
};
const label = (value: string) => status[value] || value;
const unknown = (value: string | null) => value ?? '未知';
const limit = (layer: BudgetLayer) => layer.limitMode === 'UNLIMITED' ? '不限额（原生返回）' :
  layer.limitMode === 'LIMIT' ? layer.maxBudget !== null && layer.currency === 'CNY' ? `${layer.maxBudget} CNY` : '已设置上限，币种未核验' : '未知';

function LayerCard({ layer }: { layer: BudgetLayer }) {
  if (layer.visibility === 'RESTRICTED') return <Card className="budget-layer" title="上级预算限制">
    <Typography.Paragraph>此层限制适用；当前无权查看明细。</Typography.Paragraph>
  </Card>;
  return <Card className="budget-layer" title={<Space wrap><span>{layer.name}</span><Tag>{label(layer.relation)}</Tag></Space>}>
    <Descriptions column={{ xs: 1, md: 2 }} size="small" items={[
      { key: 'limit', label: '上限', children: limit(layer) },
      { key: 'binding', label: '原生绑定', children: label(layer.bindingStatus) },
      { key: 'spend', label: '已用金额', children: layer.nativeSpend !== null && layer.currency === 'CNY' ? `${layer.nativeSpend} CNY` : layer.spendVisibility === 'RESTRICTED' ? '无权查看' : '未知' },
      { key: 'source', label: '消费来源', children: label(layer.spendSource) },
      { key: 'evidence', label: '来源核验', children: label(layer.evidenceStatus) },
      { key: 'asof', label: '本层读取时间', children: layer.asOf },
      { key: 'start', label: '周期开始', children: unknown(layer.cycle.start) },
      { key: 'end', label: '原生重置时间', children: unknown(layer.budgetResetAt) },
      { key: 'zone', label: '周期时区', children: layer.cycle.timezone },
      { key: 'cycle', label: '周期核验', children: layer.cycle.readiness === 'BOUNDARY_MATCHED' ? '仅重置边界匹配，完整周期未核验' : label(layer.cycle.readiness) },
      { key: 'write', label: '写入同步', children: budgetSyncLabel(layer.sync.writeState) },
      { key: 'cache', label: '执行缓存同步', children: label(layer.sync.cacheState) },
      { key: 'reservation', label: '在途占用', children: '未知' },
      { key: 'available', label: '精确可用余额', children: '未知' }
    ]} />
    {layer.nativeValues && <div className="budget-native-values" aria-label="未核验原生数值">
      <Typography.Text strong>原生数值，币种未核验</Typography.Text>
      <Descriptions size="small" column={1} items={[
        { key: 'raw-limit', label: '原生上限数值', children: layer.limitMode === 'UNLIMITED' ? '不限额（原生返回）' : unknown(layer.nativeValues.maxBudget) },
        { key: 'raw-spend', label: '原生已用数值', children: layer.spendVisibility === 'RESTRICTED' || layer.nativeValues.spendStatus === 'NOT_AUTHORIZED' ? '无权查看' : layer.nativeValues.spend ?? label(layer.nativeValues.spendStatus) }
      ]} />
    </div>}
    {layer.stale && <Alert type="warning" title="原生数据可能属于旧周期，当前消费未确认" />}
    {layer.missingFields.length > 0 && <details><summary>缺失来源与原因</summary><ul>
      {layer.missingFields.map((gap, index) => <li key={index}>{gap.field}：{gap.reason}</li>)}
    </ul></details>}
  </Card>;
}

export default function BudgetView({ view, retained }: { view: CurrentBudgetView; retained: boolean }) {
  return <section aria-label="逐层预算" className="budget-observation">
    <Card title="当前预算来源" size="small">
      <Descriptions size="small" column={{ xs: 1, md: 2 }} items={[
        { key: 'source', label: '来源', children: 'LiteLLM 原生管理接口' },
        { key: 'asof', label: '读取时间', children: view.asOf },
        { key: 'state', label: '数据状态', children: retained || view.stale ? '可能过期' : label(view.evidenceStatus) },
        { key: 'watermark', label: '采集水位', children: unknown(view.watermark) },
        { key: 'complete', label: '数据完整性', children: label(view.coverage.completeness) },
        { key: 'observed', label: '已读取原生来源的层数', children: `${view.coverage.observedLayers} / ${view.coverage.applicableLayers}` },
        { key: 'blocking', label: '阻断来源', children: view.blockingSourcesStatus === 'NOT_INTEGRATED' ? '未接入，无法确认' : '未知' },
        { key: 'reservation', label: '在途占用', children: '未知' },
        { key: 'available', label: '精确可用余额', children: '未知' }
      ]} />
      <Typography.Paragraph type="secondary">逐层限制共同适用；各层金额不能相加，也不能据此推算精确可用余额。当前展示只读来源，不代表执行 Key 已获准使用。</Typography.Paragraph>
    </Card>
    {view.layers.map((layer, index) => <LayerCard key={index} layer={layer} />)}
  </section>;
}

