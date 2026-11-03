import { formatNativeAmount } from '../../../utils/nativeAmount';
import type { EChartsOption } from 'echarts';
import { Alert, Select, Space, Typography } from 'antd';
import ReactECharts from 'echarts-for-react';
import { useState } from 'react';
import type { UsageOverview } from '@/api/enterprise/usageTypes';
import { usageTrend, type UsageTrendKind } from './usageMetrics';

const options = [
  { value: 'calls', label: '原生请求次数' },
  { value: 'tokens', label: '上报 token' },
  { value: 'spend', label: '原始金额（币种未核验）' },
  { value: 'timing', label: '成功调用样本平均耗时' }
];

export default function NativeUsageTrends({ snapshot }: { snapshot: UsageOverview }) {
  const [kind, setKind] = useState<UsageTrendKind>('calls');
  const trend = usageTrend(snapshot.range, snapshot.nativeReference.days, kind);
  const hasValues = trend.series.some(series => series.values.some(value => value !== null));
  const option: EChartsOption = {
    animation: false,
    aria: { enabled: true },
    grid: { left: 80, right: 30, top: 65, bottom: 60, containLabel: true },
    legend: { type: 'scroll' },
    tooltip: {
      trigger: 'axis', renderMode: 'richText',
      formatter: params => {
        const points = Array.isArray(params) ? params : [params];
        return [points[0]?.name ?? '', ...points.map(point => {
          const data = point.data as { exact?: string } | null;
          const raw = data?.exact;
          return `${point.seriesName}: ${kind === 'spend' && raw != null ? formatNativeAmount(raw) + '（原生返回值：' + raw + '）' : raw ?? '未知'}`;
        })].join('\n');
      }
    },
    xAxis: { type: 'category', data: trend.dates, name: '原生日期标签', nameLocation: 'middle', nameGap: 38 },
    yAxis: { type: 'value', name: trend.unit, min: 0 },
    series: trend.series.map(series => ({
      name: series.name, type: kind === 'calls' ? 'bar' : 'line', connectNulls: false,
      // Chart geometry is approximate; exact validated decimal strings remain in tooltips and the table.
      data: series.values.map(value => value === null ? null : { value: Number(value), exact: value })
    }))
  };
  return <section aria-label="原生每日趋势">
    <Space wrap>
      <Typography.Title level={4}>原生每日趋势</Typography.Title>
      <Select aria-label="趋势指标" value={kind} onChange={setKind} options={options} virtual={false} style={{ minWidth: 240 }} />
    </Space>
    <Typography.Paragraph type="secondary">与下表使用同一次查询和日期范围。缺失日期留空，不补零；日界未核验。图形刻度为近似值，金额按展示精度显示，原生返回值可在提示中查看；耗时只反映有效计时样本。</Typography.Paragraph>
    {hasValues ? <div role="img" aria-label={`${options.find(option => option.value === kind)?.label}趋势图，${snapshot.range.startDate} 至 ${snapshot.range.endDate}`}>
      <ReactECharts option={option} notMerge opts={{ renderer: 'svg' }} style={{ height: 320 }} />
    </div> : <Alert type="info" title="所选指标没有可用日记录，趋势未知" />}
  </section>;
}
