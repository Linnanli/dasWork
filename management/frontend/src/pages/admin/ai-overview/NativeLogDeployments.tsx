import NativeAmount from './NativeAmount';
import { Alert, Table, Typography } from 'antd';
import type { EChartsOption } from 'echarts';
import ReactECharts from 'echarts-for-react';
import type { LogDay, DeploymentGroup, DeploymentReference } from '@/api/enterprise/nativeLogTypes';

const metrics = (prefix: 'totals' | 'metrics') => ([
  ['logRows', '日志条数'], ['successfulRows', '原生成功条数'], ['failedRows', '原生失败条数'], ['unrecognizedRows', '状态未识别条数'],
  ['inputTokens', '输入 token'], ['outputTokens', '输出 token'], ['totalTokens', '总 token'], ['rawAmount', '原始金额（币种未核验）']
].map(([field, title]) => ({ title, dataIndex: [prefix, field], render: (value: string | null) => field === 'rawAmount' ? <NativeAmount value={value} /> : value ?? '未知' })));

export function OrganizationLogDays({ days }: { days: LogDay[] }) {
  return <section aria-label="企业日志上海日汇总">
    <Typography.Title level={4}>企业日志上海日汇总</Typography.Title>
    <Typography.Paragraph type="secondary">按请求开始时间汇总该企业当前日期范围内的已记录日志，包含日志其他页。采集完整性和金额币种尚未核验。</Typography.Paragraph>
    <Table<LogDay> size="small" rowKey="shanghaiDate" dataSource={days} pagination={false} scroll={{ x: 920 }}
      locale={{ emptyText: '未取得企业日志，无法判断是否有使用' }}
      columns={[{ title: '上海日期', dataIndex: 'shanghaiDate' }, ...metrics('metrics')]} />
  </section>;
}

export default function NativeLogDeployments({ reference }: { reference: DeploymentReference }) {
  const groups = [...reference.groups].sort((a, b) => Number(b.totals.logRows) - Number(a.totals.logRows) || a.deploymentId.localeCompare(b.deploymentId));
  const top = groups.slice(0, 10);
  const option: EChartsOption = {
    animation: false, aria: { enabled: true }, grid: { left: 20, right: 40, top: 20, bottom: 35, containLabel: true },
    tooltip: { trigger: 'item', renderMode: 'richText' }, xAxis: { type: 'value', min: 0, minInterval: 1 },
    yAxis: { type: 'category', inverse: true, data: top.map(group => group.deploymentId) },
    series: [{ type: 'bar', data: top.map(group => Number(group.totals.logRows)) }]
  };
  return <section aria-label="日志部署分组">
    <Typography.Title level={4}>部署分组：当前日志筛选结果</Typography.Title>
    <Typography.Paragraph type="secondary">按记录中的原生部署编号分组，统计全部匹配日志，包含日志其他页；日明细按开始时间转换为上海日期。这里的日志条数不等同于完整调用次数或上方日聚合统计，空结果不能证明零使用。</Typography.Paragraph>
    {reference.state !== 'OBSERVED' ? <Alert type="info" title="部署分组暂不可核验，日志分页仍可查看" /> : <>
      <Typography.Paragraph>缺少可展示部署编号的日志 {reference.unassignedRows} 条，未推测归组。任一记录缺少数值时，相应分组或日合计显示未知。</Typography.Paragraph>
      {!groups.length ? <Alert type="info" title="未取得可展示的部署分组，不能据此认定零使用" /> : <>
        <div role="img" aria-label="部署日志条数前十排行图"><ReactECharts option={option} notMerge opts={{ renderer: 'svg' }} style={{ height: Math.max(220, top.length * 32 + 55) }} /></div>
        <Table<DeploymentGroup> size="small" rowKey="deploymentId" dataSource={groups} scroll={{ x: 1300 }} pagination={{ pageSize: 10, showSizeChanger: false }}
          columns={[{ title: '原生部署编号', dataIndex: 'deploymentId' }, ...metrics('totals')]}
          expandable={{ expandedRowRender: group => <section aria-label={`${group.deploymentId}上海日期明细`}><Table<LogDay> size="small" rowKey="shanghaiDate" dataSource={group.days}
            pagination={false} columns={[{ title: '上海日期（开始时间）', dataIndex: 'shanghaiDate' }, ...metrics('metrics')]} /></section> }} />
      </>}
    </>}
  </section>;
}
