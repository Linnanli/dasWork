import { Alert, Button, Card, Descriptions, Empty, List, Space, Spin, Tag, Typography } from 'antd';
import { getPersonModels } from '@/api/enterprise/personModels';
import { getCurrentBudget } from '@/api/enterprise/budgets';
import BudgetView from '@/pages/admin/budgets/BudgetView';
import { useBudgetRead } from '@/pages/admin/budgets/useBudgetRead';

/** Independent read sources: an unavailable native budget must not be shown as a zero balance. */
export default function PersonAiPanel({ personId, onUnavailable }: { personId: string; onUnavailable: (status: 403 | 404) => void }) {
  const clear = (kind: string) => {
    if (kind === 'ACCESS_LOST') onUnavailable(403);
    if (kind === 'OBJECT_LOST') onUnavailable(404);
  };
  const models = useBudgetRead(`person-models:${personId}`, () => getPersonModels(personId), true, clear);
  const budget = useBudgetRead(`person-budget:${personId}`, () => getCurrentBudget({ subjectType: 'USER', subjectId: personId }), true, clear);
  return <Space className="enterprise-budgets-page" orientation="vertical" size="large" style={{ width: '100%' }}>
    <section aria-label="人员有效模型">
      <Card title="当前有效模型" extra={<Button onClick={() => void models.refresh()}>刷新模型</Button>}>
        {models.loading && <Spin aria-label="读取有效模型" />}
        {models.error && <Alert type="warning" title="有效模型读取失败" description={models.error} />}
        {models.data && <>
          {models.failure && <Alert type="warning" title="以下是上次查询结果，当前授权尚未确认" />}
          <Descriptions column={{ xs: 1, md: 2 }} size="small" items={[
            { key: 'source', label: '来源', children: '当前模型授权与业务资格' },
            { key: 'asof', label: '读取时间', children: models.data.asOf }
          ]} />
          <Typography.Paragraph type="secondary">仅显示同时满足模型资格与企业、各级部门、人员授权的模型。当前结果不代表执行 Key 已签发或预算充足。</Typography.Paragraph>
          <List dataSource={models.data.items} rowKey="id" locale={{ emptyText: <Empty description="当前没有同时满足资格与授权的模型" /> }}
            renderItem={item => <List.Item><Space><Typography.Text strong>{item.name}</Typography.Text><Typography.Text type="secondary">模型 {item.id}</Typography.Text></Space></List.Item>} />
          <Typography.Title level={5}>授权继承路径</Typography.Title>
          <List dataSource={models.data.authorizationPath} renderItem={layer => <List.Item>
            {layer.visibility === 'RESTRICTED' ? <Typography.Text type="secondary">上级授权限制 · 无权查看明细</Typography.Text> :
              <Space><Typography.Text>{layer.name}</Typography.Text><Tag>{layer.allowMode === 'INHERIT' ? '继承上级范围' : '显式范围'}</Tag><Typography.Text type="secondary">版本 {layer.version}</Typography.Text></Space>}
          </List.Item>} />
        </>}
      </Card>
    </section>
    <section aria-label="人员当前预算">
      <Space style={{ marginBottom: 12 }}><Typography.Title level={5} style={{ margin: 0 }}>当前周期预算</Typography.Title><Button onClick={() => void budget.refresh()}>刷新预算</Button></Space>
      <Typography.Paragraph type="secondary">展示当前组织路径的预算，与历史使用统计分开。金额、币种或消费来源未核验时保留未知。</Typography.Paragraph>
      {budget.loading && <Spin aria-label="读取当前预算" />}
      {budget.error && <Alert type="warning" title="当前预算读取失败" description={budget.error} />}
      {budget.data && <BudgetView view={budget.data} retained={!!budget.failure} />}
    </section>
  </Space>;
}
