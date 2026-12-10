import { formatNativeAmount } from '../../../utils/nativeAmount';
import NativeAmount from './NativeAmount';
import { Alert, Select, Space, Table, Typography } from 'antd';
import type { EChartsOption } from 'echarts';
import ReactECharts from 'echarts-for-react';
import { useState } from 'react';
import type { UsageDay, UsageGroup, UsageGrouping } from '@/api/enterprise/usageTypes';
import { rankUsageGroups } from './usageMetrics';

const dimensions = [{ value: 'MODEL', label: '原生模型名' }, { value: 'MODEL_GROUP', label: '原生模型组' }, { value: 'PROVIDER', label: '原生 Provider' }];
const metrics = [{ value: 'nativeCalls', label: '原生次数' }, { value: 'totalTokens', label: '总 token' }, { value: 'rawSpend', label: '原始金额（币种未核验）' }];
const dayColumns = [
  { title: '原生日期标签', dataIndex: 'nativeDate' },
  { title: '原生次数', dataIndex: ['counters', 'nativeCalls'] },
  { title: '输入 token', dataIndex: ['counters', 'inputTokens'] },
  { title: '输出 token', dataIndex: ['counters', 'outputTokens'] },
  { title: '总 token', dataIndex: ['counters', 'totalTokens'] },
  { title: '缓存读取输入 token', dataIndex: ['cacheTokens', 'readInputTokens'], render: (v: string | null) => v ?? '未知' },
  { title: '缓存创建输入 token', dataIndex: ['cacheTokens', 'creationInputTokens'], render: (v: string | null) => v ?? '未知' },
  { title: '原始金额（币种未核验）', dataIndex: ['counters', 'rawSpend'], render: (value: string) => <NativeAmount value={value} /> }
];

export default function NativeUsageGroups({ groupings }: { groupings: UsageGrouping[] }) {
  const [dimension, setDimension] = useState('MODEL');
  const [metric, setMetric] = useState<'nativeCalls' | 'totalTokens' | 'rawSpend'>('nativeCalls');
  const grouping = groupings.find(item => item.dimension === dimension);
  const groups = rankUsageGroups(grouping?.groups ?? [], metric), top = groups.slice(0, 10);
  const option: EChartsOption = {
    animation: false, aria: { enabled: true }, grid: { left: 20, right: 40, top: 20, bottom: 45, containLabel: true },
    tooltip: { trigger: 'item', renderMode: 'richText', formatter: point => {
      const value = Array.isArray(point) ? point[0] : point;
      const raw = (value.data as { exact: string }).exact;
      return `${value.name}: ${metric === 'rawSpend' ? formatNativeAmount(raw) + '（原生返回值：' + raw + '）' : raw}`;
    } },
    xAxis: { type: 'value', min: 0 }, yAxis: { type: 'category', inverse: true, data: top.map(group => group.value) },
    series: [{ type: 'bar', data: top.map(group => ({ value: Number(group.totals[metric]), exact: group.totals[metric] })) }]
  };
  return <section aria-label="原生分组排行">
    <Space wrap><Typography.Title level={4}>原生分组排行</Typography.Title>
      <Select aria-label="统计分组" value={dimension} onChange={setDimension} options={dimensions} virtual={false} style={{ minWidth: 170 }} />
      <Select aria-label="排行指标" value={metric} onChange={setMetric} options={metrics} virtual={false} style={{ minWidth: 240 }} />
    </Space>
    <Typography.Paragraph type="secondary">与企业总计使用同一次查询和日期范围。仅展示原生已记录的分组值；缺少模型标签的记录可能未归组，不补零或推算占比。Provider 的 unknown 沿用原生含义，不代表已识别供应商。模型名和模型组不等同于业务模型或 deployment；部署分组需单独查询下方原生日志，使用当前日志筛选结果。</Typography.Paragraph>
    {grouping?.state !== 'OBSERVED' ? <Alert type="info" title="该分组来源无法核对，旧结果已隐藏" /> : !groups.length
      ? <Alert type="info" title="原生未返回该分组记录，不能据此认定零使用" /> : <>
        <Typography.Paragraph type="secondary">图中展示当前指标前 10 项；表格保留全部已返回项，展开可查看同范围的日记录。图形刻度近似，金额按展示精度显示，原生返回值可在提示中查看。</Typography.Paragraph>
        <div role="img" aria-label={`${dimensions.find(item => item.value === dimension)?.label}按${metrics.find(item => item.value === metric)?.label}排行图`}>
          <ReactECharts option={option} notMerge opts={{ renderer: 'svg' }} style={{ height: Math.max(220, top.length * 32 + 65) }} />
        </div>
        <Table<UsageGroup> size="small" rowKey="value" dataSource={groups} scroll={{ x: 950 }} pagination={{ pageSize: 10, showSizeChanger: false }}
          expandable={{ expandedRowRender: group => <section aria-label={`${group.value}每日明细`}><Table<UsageDay> size="small" rowKey="nativeDate" dataSource={group.days} pagination={false} columns={dayColumns} /></section> }}
          columns={[
            { title: '原生分组值', dataIndex: 'value' }, { title: '原生次数', dataIndex: ['totals', 'nativeCalls'] },
            { title: '原生成功', dataIndex: ['totals', 'successfulCalls'] }, { title: '原生失败', dataIndex: ['totals', 'failedCalls'] },
            { title: '输入 token', dataIndex: ['totals', 'inputTokens'] }, { title: '输出 token', dataIndex: ['totals', 'outputTokens'] },
            { title: '总 token', dataIndex: ['totals', 'totalTokens'] },
            { title: '缓存读取输入 token', dataIndex: ['cacheTokens', 'readInputTokens'], render: v => v ?? '未知' },
            { title: '缓存创建输入 token', dataIndex: ['cacheTokens', 'creationInputTokens'], render: v => v ?? '未知' },
            { title: '原始金额（币种未核验）', dataIndex: ['totals', 'rawSpend'], render: (value: string) => <NativeAmount value={value} /> }
          ]} />
      </>}
  </section>;
}
