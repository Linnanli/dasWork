import { Alert, Button, Table, Typography } from 'antd';
import { useState } from 'react';
import type { NativePermissionAuthenticationFailure } from '@/api/enterprise/nativePermissionTypes';
import { getNativePermissionAuthenticationFailures } from '@/api/enterprise/ai';
import { useAiRead } from './useAiRead';

const phases: Record<NativePermissionAuthenticationFailure['phase'], string> = {
  AUTH_OBJECT_READ: '原生认证对象读取失败',
  AUTH_OBJECT_MATCH: '原生认证对象与期望不一致',
  INGRESS_SOURCE_READ: '实际入口来源核对失败',
  SOURCE_COMMIT: '发布观察前来源核验失败'
};

/** Enterprise history stays separate from the selected subject and from current execution readiness. */
export default function NativePermissionAuthenticationFailures() {
  const [page, setPage] = useState(1);
  const pageSize = 20;
  const current = useAiRead(`native-permission-authentication-failures:${page}`, async () => {
    const value = await getNativePermissionAuthenticationFailures(page, pageSize);
    if (
      value.contractVersion !== 'LITELLM_NATIVE_V1' ||
      value.schemaVersion !== 'NATIVE_PERMISSION_AUTHENTICATION_FAILURES_V1' ||
      value.scope !== 'ENTERPRISE_HISTORY' ||
      value.failures.page !== page ||
      value.failures.pageSize !== pageSize
    )
      throw new Error('认证观察失败查询合同不匹配，请刷新后重试');
    return value;
  });
  return (
    <section aria-label="全企业认证观察失败记录">
      <Typography.Title level={5}>全企业认证观察失败记录</Typography.Title>
      <Typography.Paragraph type="secondary">
        按原尝试保留历史失败；后续成功不会删除记录。原生观察时间与本地尝试时间分别展示，本列表不代表当前网关生效状态。历史未记录的失败阶段不会自动补齐。
      </Typography.Paragraph>
      <Button onClick={() => void current.refresh()} style={{ marginBottom: 12 }}>
        刷新认证观察失败
      </Button>
      {current.error && (
        <Alert
          type="error"
          title={current.error}
          description={current.data ? '下方保留上次失败记录，本次查询尚未确认。' : '认证观察失败记录暂不可读取。'}
        />
      )}
      <Table<NativePermissionAuthenticationFailure>
        size="small"
        rowKey="attemptId"
        loading={current.loading}
        dataSource={current.data?.failures.items ?? []}
        scroll={{ x: 1200 }}
        locale={{ emptyText: '尚无已记录的认证观察失败；不代表网关已生效' }}
        pagination={{
          current: page,
          pageSize,
          total: current.data?.failures.total ?? 0,
          showSizeChanger: false,
          onChange: setPage
        }}
        columns={[
          { title: '部门', key: 'department', render: (_, row) => row.departmentName ?? `部门 ${row.departmentId}` },
          { title: '失败阶段', key: 'phase', render: (_, row) => phases[row.phase] ?? '失败阶段未知' },
          { title: '原尝试序号', dataIndex: 'sequence' },
          { title: '尝试开始时间', dataIndex: 'startedAt' },
          { title: '尝试结束时间', dataIndex: 'completedAt' },
          { title: '原生观察时间', key: 'native', render: (_, row) => row.nativeObservedAt ?? '未取得原生观察' },
          { title: '失败记录时间', dataIndex: 'recordedAt' },
          { title: '所属批次', key: 'batch', render: (_, row) => (row.currentBatch ? '当前批次' : '历史批次') },
          {
            title: '后续尝试',
            key: 'latest',
            render: (_, row) => (row.latestAttempt ? '该计划尚无后续尝试' : '该计划已有后续尝试')
          }
        ]}
      />
    </section>
  );
}
