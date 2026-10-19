import { Alert, Button, Descriptions, Space, Table, Typography } from 'antd';
import { useState } from 'react';
import type { ObservedInstance } from '@/api/enterprise/governanceTypes';
import { listGovernanceLoadReports } from '@/api/enterprise/governance';
import AiTable from '../ai-catalog/AiTable';
import { useAiRead } from '../ai-catalog/useAiRead';
const alignment = {
  CURRENT_LOADED: '当前目标已加载',
  STALE: '与当前目标不一致',
  NEVER_REPORTED: '尚无加载回报',
  SOURCE_UNAVAILABLE: '来源当前不可用',
  REPORTED_UNLOADED: '回报未加载',
  REPORTED_LOADING: '回报加载中',
  REPORTED_FAILED: '回报加载失败'
};
export default function LoadReports() {
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<20 | 50 | 100>(20);
  const read = useAiRead(`governance-load:${page}:${size}`, () => listGovernanceLoadReports({ page, pageSize: size }));
  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="middle">
      <Alert
        type="info"
        title="完整客户端清单与在线状态未知"
        description="以下仅列出服务端已登记的执行实例，不能据此计算完整客户端数量或加载覆盖率。未接入独立进程证明；来源为首期 TRUSTED_MAIN_V1 业务身份。"
      />
      <Button onClick={() => void read.refresh()}>刷新加载回报</Button>
      {read.error && <Alert type="error" title={read.error} />}
      <AiTable<ObservedInstance>
        rowKey="executionInstanceId"
        data={read.data?.observedInstances}
        loading={read.loading}
        page={page}
        pageSize={size}
        onPage={(next, nextSize) => {
          setPage(next);
          setSize(nextSize as 20 | 50 | 100);
        }}
        columns={[
          {
            title: '原执行实例',
            dataIndex: 'executionInstanceId',
            render: value => <Typography.Text style={{ overflowWrap: 'anywhere' }}>{value}</Typography.Text>
          },
          { title: '用户 ID', dataIndex: 'subjectId' },
          {
            title: '当前加载判断',
            render: (_, item) => alignment[item.alignment] ?? item.alignment
          },
          { title: '原回报状态', render: (_, item) => item.reported?.state ?? '尚无回报' },
          { title: '服务端接收时间', render: (_, item) => item.receipt?.receivedAt ?? '尚无回报' },
          { title: '原反馈序号', render: (_, item) => item.receipt?.sequence ?? '无' },
          { title: '当前阻断原因', render: (_, item) => item.blockedReasons.join('；') || '无' },
          {
            title: '目标与原回报',
            render: (_, item) => (
              <details>
                <summary>查看目标详情</summary>
                <Descriptions
                  size="small"
                  column={1}
                  items={[
                    {
                      key: 'source',
                      label: '来源状态',
                      children: item.sourceState === 'PG_BUSINESS_RECORD_CURRENT' ? '业务身份记录当前有效' : '不可用'
                    },
                    { key: 'registered', label: '实例登记时间', children: item.registeredAt },
                    { key: 'expiry', label: '业务来源失效时间', children: item.sourceExpiresAt },
                    {
                      key: 'receipt',
                      label: '收到原回报时是否匹配',
                      children: item.receipt
                        ? item.receipt.currentLoadedAtReceipt
                          ? '是（仅代表当时）'
                          : '否'
                        : '尚无回报'
                    },
                    {
                      key: 'reported-blockers',
                      label: '原回报原因',
                      children: item.reported?.blockedReasons.join('；') || '无'
                    }
                  ]}
                />
                <Typography.Title level={5}>当前应加载目标</Typography.Title>
                <Table
                  size="small"
                  pagination={false}
                  rowKey="policyId"
                  dataSource={item.currentTargets}
                  columns={[
                    { title: '策略', dataIndex: 'policyId' },
                    { title: '版本', dataIndex: 'revision' },
                    {
                      title: '摘要',
                      dataIndex: 'digest',
                      render: value => <span style={{ overflowWrap: 'anywhere' }}>{value}</span>
                    },
                    {
                      title: '原因',
                      render: (_, target) => target.blockedReasons.join('；') || '无'
                    }
                  ]}
                />
                <Typography.Title level={5}>原实例实际回报目标</Typography.Title>
                <Table
                  size="small"
                  pagination={false}
                  rowKey="policyId"
                  dataSource={item.reported?.targets ?? []}
                  columns={[
                    { title: '策略', dataIndex: 'policyId' },
                    { title: '版本', dataIndex: 'revision' },
                    { title: '原状态', dataIndex: 'state' },
                    {
                      title: '摘要',
                      dataIndex: 'digest',
                      render: value => <span style={{ overflowWrap: 'anywhere' }}>{value}</span>
                    },
                    { title: '原因', dataIndex: 'reason' }
                  ]}
                />
              </details>
            )
          }
        ]}
      />
    </Space>
  );
}
