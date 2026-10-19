import { Alert, Descriptions, Space, Table, Typography } from 'antd';
import type { Preview, Validation } from '@/api/enterprise/governanceTypes';
import { actionLabels, decisions, scopeText } from './language';
export function Blockers({ reasons }: { reasons: string[] }) {
  return reasons.length ? (
    <Alert
      type="warning"
      title="发布前仍需解决"
      description={
        <ul>
          {reasons.map(reason => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      }
    />
  ) : null;
}
export default function PolicyResults({ validation, preview }: { validation?: Validation; preview?: Preview }) {
  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="middle">
      {validation && (
        <>
          <Typography.Title level={5}>实际校验结果 · 草稿版本 {validation.draftVersion}</Typography.Title>
          <Typography.Paragraph>
            校验时间 {validation.checkedAt} · 控制版本 {validation.controlVersion} · 组织版本{' '}
            {validation.organizationVersion}
          </Typography.Paragraph>
          {validation.issues.length > 0 && (
            <Table
              rowKey={(_, index) => String(index)}
              size="small"
              pagination={false}
              scroll={{ x: 'max-content' }}
              dataSource={validation.issues}
              columns={[
                { title: '字段', dataIndex: 'field' },
                { title: '规则', dataIndex: 'ruleId' },
                { title: '问题代码', dataIndex: 'code' }
              ]}
            />
          )}
          <Table
            rowKey="sampleId"
            size="small"
            pagination={false}
            scroll={{ x: 'max-content' }}
            dataSource={validation.samples}
            locale={{ emptyText: '配置不满足时不会运行样例' }}
            columns={[
              { title: '样例 ID', dataIndex: 'sampleId' },
              { title: '与预期比较', render: (_, item) => (item.passed ? '通过' : '不一致') },
              {
                title: '实际决策',
                render: (_, item) => decisions[item.actual.decision] ?? item.actual.decision
              },
              {
                title: '实际全部命中',
                render: (_, item) =>
                  item.actual.matches
                    .map(rule => `${rule.ruleId} · ${decisions[rule.decision]} · ${rule.reason}`)
                    .join('；') || '无匹配'
              },
              {
                title: '决定原因',
                render: (_, item) =>
                  item.actual.reasons.map(rule => `${rule.ruleId}：${rule.reason}`).join('；') || '无'
              },
              { title: '故障', render: (_, item) => item.actual.faults.join('；') || '无' },
              {
                title: '确认秒数',
                render: (_, item) => item.actual.confirmationTtlSeconds ?? '不适用'
              }
            ]}
          />
          <Blockers reasons={validation.blockedReasons} />
        </>
      )}
      {preview && (
        <>
          <Typography.Title level={5}>4. 发布影响预览</Typography.Title>
          <Descriptions
            bordered
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              { key: 'scope', label: '适用主体', children: scopeText(preview.scope) },
              {
                key: 'actions',
                label: '动作 / 能力',
                children: preview.scope.actions.map(action => actionLabels[action] ?? action).join('、')
              },
              { key: 'users', label: '影响用户数', children: preview.affectedUsers },
              {
                key: 'clients',
                label: '影响客户端数',
                children: preview.affectedClients === null ? '未知（完整客户端清单未接入）' : preview.affectedClients
              },
              {
                key: 'added',
                label: '新增规则',
                children: preview.addedRuleIds.join('、') || '无'
              },
              {
                key: 'changed',
                label: '变更规则',
                children: preview.changedRuleIds.join('、') || '无'
              },
              {
                key: 'removed',
                label: '移除规则',
                children: preview.removedRuleIds.join('、') || '无'
              },
              { key: 'expiry', label: '预览失效时间', children: preview.expiresAt },
              {
                key: 'digest',
                label: '目标摘要',
                children: (
                  <Typography.Text style={{ overflowWrap: 'anywhere' }}>
                    {preview.digest || '尚无有效文档'}
                  </Typography.Text>
                )
              }
            ]}
          />
          <Blockers reasons={preview.blockedReasons} />
        </>
      )}
    </Space>
  );
}
