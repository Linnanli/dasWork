import { Alert, Button, Card, Descriptions, Form, Input, Result, Space, Spin, Table, Typography } from 'antd';
import { useState } from 'react';
import { getUsageOverview, validUsageRange } from '@/api/enterprise/usage';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from '../ai-catalog/access';
import { useAiRead } from '../ai-catalog/useAiRead';
import UsageExportControl from './UsageExportControl';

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
  return <main aria-label="AI 用量概览" style={{ display: 'grid', gap: 16 }}>
    <Typography.Title level={2}>AI 用量概览</Typography.Title>
    <Alert type="info" title="统计口径尚未全部核验" description="业务完成情况、人民币费用和上海日界趋势暂不可用。下方原生记录仅供参考，原生成功次数不代表任务完成；记录为空或为零，也不能证明没有调用或费用。" />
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
          { key: 'cost', label: '人民币费用（CNY）', children: '未知' },
          { key: 'trend', label: '上海日界趋势', children: '暂不可用' },
          { key: 'watermark', label: '采集完整性', children: '无法确认' }
        ]} />
      </Card>
      <Card title="原生记录参考">
        <Typography.Paragraph type="secondary">日期采用原生记录的日期标签，日界未核验。此处包含该企业原生统计记录的各类调用；未核验 token 是否完整上报，金额未确认币种，不计入人民币费用。</Typography.Paragraph>
        {ref?.state === 'UNKNOWN' ? <Alert type="warning" title="原生来源未知" description={value.reasonCodes.join(' · ')} /> : <>
          <Descriptions items={[
            { key: 'calls', label: '原生累计次数', children: ref?.totals?.nativeCalls },
            { key: 'success', label: '原生成功次数', children: ref?.totals?.successfulCalls },
            { key: 'failed', label: '原生失败次数', children: ref?.totals?.failedCalls },
            { key: 'spend', label: '原生金额（币种未核验）', children: ref?.totals?.rawSpend },
            { key: 'tokens', label: '原生总 token（上报完整性未知）', children: ref?.totals?.totalTokens }
          ]} />
          <section aria-label="原生成功调用耗时参考">
            <Typography.Paragraph type="secondary">仅含成功、非内部调用且有有效耗时的已计时样本；不能代表全部调用、业务端到端耗时或首 token 时间。平均值按样本数加权，毫秒值最多保留三位小数。</Typography.Paragraph>
            <Descriptions items={[
              { key: 'mean', label: '原生成功调用平均耗时（毫秒）', children: ref?.timing.meanResponseTimeMs ?? '未知' },
              { key: 'samples', label: '已计时样本数', children: ref?.timing.timedRequests ?? '未知' },
              { key: 'duration', label: '计时总耗时（毫秒）', children: ref?.timing.totalResponseTimeMs ?? '未知' }
            ]} />
            {ref?.timing.state !== 'OBSERVED' && <Alert type="info" title={ref?.timing.state === 'NO_SAMPLES' ? '没有有效计时样本，平均耗时未知' : '耗时来源无法核对，旧耗时已隐藏'} />}
          </section>
          <Table size="small" rowKey="nativeDate" dataSource={ref?.days} pagination={false} scroll={{ x: 800 }} locale={{ emptyText: '原生未返回日记录，不能据此认定零使用' }} columns={[
            { title: '原生日期标签', dataIndex: 'nativeDate' },
            { title: '原生次数', dataIndex: ['counters', 'nativeCalls'] },
            { title: '原生成功', dataIndex: ['counters', 'successfulCalls'] },
            { title: '原生失败', dataIndex: ['counters', 'failedCalls'] },
            { title: '输入 token', dataIndex: ['counters', 'inputTokens'] },
            { title: '输出 token', dataIndex: ['counters', 'outputTokens'] },
            { title: '原生金额（币种未核验）', dataIndex: ['counters', 'rawSpend'] },
            { title: '已计时样本', dataIndex: ['timing', 'timedRequests'], render: v => v ?? '未知' },
            { title: '样本平均耗时（毫秒）', dataIndex: ['timing', 'meanResponseTimeMs'], render: v => v ?? '未知' }
          ]} />
        </>}
        <Descriptions size="small" style={{ marginTop: 16 }} items={[
          { key: 'range', label: '当前日期筛选', children: `${value.range.startDate} ~ ${value.range.endDate}` },
          { key: 'asof', label: '本次读取时间', children: value.asOf },
          { key: 'observed', label: '原生来源读取时间', children: ref?.observedAt ?? '未取得' },
          { key: 'snapshot', label: '本次查询编号', children: value.snapshotId }
        ]} />
        <UsageExportControl key={value.snapshotId} snapshot={value} />
      </Card>
    </>}
  </main>;
}
export default function AiOverviewPage() {
  const identity = useEnterpriseStore(s => s.identity), generation = useEnterpriseStore(s => s.generation);
  const [denied, setDenied] = useState(false);
  if (denied || identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE') return <Result status="403" title="无企业用量查看权限" />;
  return <AiAccessContext.Provider value={() => setDenied(true)}><Overview key={generation} /></AiAccessContext.Provider>;
}
