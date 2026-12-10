import NativeAmount from './NativeAmount';
import { Alert, Button, Card, Descriptions, Form, Input, Result, Space, Spin, Table, Typography } from 'antd';
import { useState } from 'react';
import { getUsageOverview, validUsageRange } from '@/api/enterprise/usage';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from '../ai-catalog/access';
import { useAiRead } from '../ai-catalog/useAiRead';
import UsageExportControl from './UsageExportControl';
import NativeUsageTrends from './NativeUsageTrends';
import NativeUsageGroups from './NativeUsageGroups';
import NativeLogs from './NativeLogs';
import { metricText, usageMetrics } from './usageMetrics';

function initialRange(): UsageRange {
  const endDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());
  return { startDate: new Date(Date.parse(endDate) - 6 * 86_400_000).toISOString().slice(0, 10), endDate };
}
function Overview() {
  const [range, setRange] = useState(initialRange);
  const [draft, setDraft] = useState(range);
  const [notice, setNotice] = useState<string>();
  const read = useAiRead('usage:' + range.startDate + ':' + range.endDate, () => getUsageOverview(range));
  const value = read.error ? undefined : read.data;
  const ref = value?.nativeReference;
  const metrics = usageMetrics(ref?.totals);
  const currency = ref?.currencyEvidence === 'CNY' ? 'CNY' : '币种未核验';
  return <main aria-label="AI 用量概览" style={{ display: 'grid', gap: 16 }}>
    <Typography.Title level={2}>AI 用量概览</Typography.Title>
    <Alert type="info" title="统计口径尚未全部核验" description="可在下方原生请求日志查询企业已记录日志的上海日汇总。人民币费用以所选范围的原生计价记录为准。" />
    <Card title="查询范围">
      <Form layout="inline" onFinish={() => {
        if (!validUsageRange(draft)) { setNotice('请选择最多 31 天的有效日期范围'); return; }
        setNotice(undefined); setRange({ ...draft });
      }}>
        <Form.Item label="原生记录起始日期"><Input aria-label="原生记录起始日期" type="date" value={draft.startDate} onChange={e => setDraft({ ...draft, startDate: e.target.value })} /></Form.Item>
        <Form.Item label="原生记录结束日期"><Input aria-label="原生记录结束日期" type="date" value={draft.endDate} onChange={e => setDraft({ ...draft, endDate: e.target.value })} /></Form.Item>
        <Button htmlType="submit" type="primary">查询日期</Button>
      </Form>
      <Space wrap style={{ marginTop: 16 }}><Button onClick={() => void read.refresh()}>刷新统计来源</Button>
        <Typography.Text type="secondary">企业范围；每 60 秒刷新，页面隐藏时暂停。预算仍按当前周期查询。</Typography.Text></Space>
      {notice && <Alert type="warning" title={notice} />}
    </Card>
    {read.error && <Alert type="warning" title="统计来源读取失败，旧结果已隐藏" description={read.error} />}
    {read.loading && <Spin tip="正在读取统计来源"><div style={{ height: 40 }} /></Spin>}
    {value && <>
      <Card title="关键指标状态">
        <Descriptions items={[
          { key: 'logical', label: '业务请求与完成率', children: '未接入' },
          { key: 'cost', label: '人民币费用（CNY）', children: <NativeAmount value={value.nativeCnyCost} /> },
          { key: 'trend', label: '上海日界趋势', children: '暂不可用' },
          { key: 'watermark', label: '采集完整性', children: '无法确认' }
        ]} />
      </Card>
      <Card title="原生记录参考">
        <Typography.Paragraph type="secondary">日期采用原生记录的日期标签，日界未核验。此处包含该企业原生统计记录的各类调用，token 上报完整性未知。</Typography.Paragraph>
        {ref?.state === 'UNKNOWN' ? <Alert type="warning" title="原生来源未知" description={value.reasonCodes.join(' · ')} /> : <>
          {value.coverage.diagnosticIsolation === 'UNVERIFIED' && <Alert type="info" title="诊断调用是否计入尚未核验" />}
          <Descriptions items={[
            { key: 'calls', label: '原生累计次数', children: ref?.totals?.nativeCalls },
            { key: 'success', label: '原生成功次数', children: ref?.totals?.successfulCalls },
            { key: 'failed', label: '原生失败次数', children: ref?.totals?.failedCalls },
            { key: 'rate', label: '原生调用成功率', children: metricText(metrics.successRate) },
            { key: 'spend', label: `原生金额（${currency}）`, children: <NativeAmount value={ref?.totals?.rawSpend} /> },
            { key: 'meanCost', label: `每次原生记录平均金额（${currency}）`, children: metricText(metrics.rawMeanCost) },
            { key: 'input', label: '输入 token', children: ref?.totals?.inputTokens },
            { key: 'output', label: '输出 token', children: ref?.totals?.outputTokens },
            { key: 'tokens', label: '原生总 token（上报完整性未知）', children: ref?.totals?.totalTokens },
            { key: 'cacheRead', label: '缓存读取输入 token', children: ref?.cacheTokens.readInputTokens ?? '未知' },
            { key: 'cacheCreate', label: '缓存创建输入 token', children: ref?.cacheTokens.creationInputTokens ?? '未知' }
          ]} />
          <Typography.Paragraph type="secondary">成功率以同范围原生成功次数除以记录次数，保留两位小数。平均金额以同范围原始金额除以记录次数，最多保留八位小数。记录次数为零时，两项均不适用。</Typography.Paragraph>
          <section aria-label="原生成功调用耗时参考">
            <Typography.Paragraph type="secondary">仅含成功、非内部调用且有有效耗时的已计时样本；不能代表全部调用、业务端到端耗时或首 token 时间。平均值按样本数加权，毫秒值最多保留三位小数。</Typography.Paragraph>
            <Descriptions items={[
              { key: 'mean', label: '原生成功调用平均耗时（毫秒）', children: ref?.timing.meanResponseTimeMs ?? '未知' },
              { key: 'samples', label: '已计时样本数', children: ref?.timing.timedRequests ?? '未知' },
              { key: 'duration', label: '计时总耗时（毫秒）', children: ref?.timing.totalResponseTimeMs ?? '未知' }
            ]} />
            {ref?.timing.state !== 'OBSERVED' && <Alert type="info" title={ref?.timing.state === 'NO_SAMPLES' ? '没有有效计时样本，平均耗时未知' : '耗时来源无法核对，旧耗时已隐藏'} />}
          </section>
          <NativeUsageTrends snapshot={value} />
          <Typography.Paragraph type="secondary">缓存读取/创建 token 为原生独立子项，沿用原生上报口径，不重复加到输入或总 token。</Typography.Paragraph>
          <Table size="small" rowKey="nativeDate" dataSource={ref?.days} pagination={false} scroll={{ x: 800 }} locale={{ emptyText: '原生未返回日记录，不能据此认定零使用' }} columns={[
            { title: '原生日期标签', dataIndex: 'nativeDate' },
            { title: '原生次数', dataIndex: ['counters', 'nativeCalls'] },
            { title: '原生成功', dataIndex: ['counters', 'successfulCalls'] },
            { title: '原生失败', dataIndex: ['counters', 'failedCalls'] },
            { title: '原生调用成功率', render: (_, day) => metricText(usageMetrics(day.counters).successRate) },
            { title: '输入 token', dataIndex: ['counters', 'inputTokens'] },
            { title: '输出 token', dataIndex: ['counters', 'outputTokens'] },
            { title: '总 token', dataIndex: ['counters', 'totalTokens'] },
            { title: '缓存读取输入 token', dataIndex: ['cacheTokens', 'readInputTokens'], render: v => v ?? '未知' },
            { title: '缓存创建输入 token', dataIndex: ['cacheTokens', 'creationInputTokens'], render: v => v ?? '未知' },
            { title: `原生金额（${currency}）`, dataIndex: ['counters', 'rawSpend'], render: (value: string) => <NativeAmount value={value} /> },
            { title: `平均原始金额（${currency}）`, render: (_, day) => metricText(usageMetrics(day.counters).rawMeanCost) },
            { title: '已计时样本', dataIndex: ['timing', 'timedRequests'], render: v => v ?? '未知' },
            { title: '样本平均耗时（毫秒）', dataIndex: ['timing', 'meanResponseTimeMs'], render: v => v ?? '未知' }
          ]} />
          <NativeUsageGroups groupings={ref!.groupings} />
        </>}
        <Descriptions size="small" style={{ marginTop: 16 }} items={[
          { key: 'range', label: '当前日期筛选', children: `${value.range.startDate} ~ ${value.range.endDate}` },
          { key: 'asof', label: '本次读取时间', children: value.asOf },
          { key: 'observed', label: '原生来源读取时间', children: ref?.observedAt ?? '未取得' },
          { key: 'snapshot', label: '本次查询编号', children: value.snapshotId }
        ]} />
      </Card>
    </>}
    <Card title="原生统计 CSV"><UsageExportControl key={range.startDate + ':' + range.endDate} range={range} /></Card>
    <Card title="原生请求日志"><NativeLogs key={range.startDate + ':' + range.endDate} range={range} /></Card>
  </main>;
}
export default function AiOverviewPage() {
  const identity = useEnterpriseStore(s => s.identity), generation = useEnterpriseStore(s => s.generation);
  const [denied, setDenied] = useState(false);
  if (denied || identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE') return <Result status="403" title="无企业用量查看权限" />;
  return <AiAccessContext.Provider value={() => setDenied(true)}><Overview key={generation} /></AiAccessContext.Provider>;
}
