import { Alert, Button, Space, Typography } from 'antd';
import { useState } from 'react';
import type { AiCapabilities, NativeCredentialVersionView, ProviderView } from '@/api/enterprise/aiTypes';
import { listAiNativeCredentialVersions } from '@/api/enterprise/ai';
import AiTable from './AiTable';
import NativeCredentialEditor from './NativeCredentialEditor';
import NativeDeletionCard from './NativeDeletionCard';
import { useAiRead } from './useAiRead';

const states: Record<NativeCredentialVersionView['state'], string> = {
  NOT_SENT: '尚未发送',
  CANCELLED_NOT_SENT: '已取消，未发送',
  WRITE_UNCONFIRMED: '写入结果待确认',
  VERIFICATION_PENDING: '等待核对',
  ADOPTION_UNVERIFIED: '采用情况待核验',
  CLEANUP_REQUIRED: '已取消，待清理'
};
const presence = { UNKNOWN: '尚未核对', PRESENT: '已发现', ABSENT: '未发现' };

export default function NativeCredentialVersions({
  providerId,
  provider,
  capabilities,
  onOperation,
  onChanged
}: {
  providerId: string;
  provider: ProviderView;
  capabilities: AiCapabilities;
  onOperation: (id: string) => void;
  onChanged: () => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<20 | 50 | 100>(20);
  const versions = useAiRead(`native-credentials:${providerId}:${page}:${pageSize}`, () =>
    listAiNativeCredentialVersions(providerId, { page, pageSize })
  );
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Alert
        type="info"
        title="原生凭据直接保存，历史版本记录保留查询"
        description="保存允许覆盖同一凭据。查询仅反映当前服务进程，不能证明本次输入值或模型采用情况。"
      />
      {versions.error && <Alert type="error" title={versions.error} />}
      <Button
        onClick={() => setEditing(true)}
        disabled={
          provider.state === 'ARCHIVED' ||
          !capabilities.nativeCredentials?.writeConfigured ||
          capabilities.nativeCredentials.contractVersion !== 'LITELLM_NATIVE_V1' ||
          capabilities.nativeCredentials.executionBackend !== 'LITELLM_DB_API' ||
          !capabilities.nativeCredentials.protocolProfiles.includes(provider.protocolProfileId)
        }
      >
        保存凭据
      </Button>
      {editing && (
        <NativeCredentialEditor
          provider={provider}
          onClose={() => {
            setEditing(false);
            void onChanged();
          }}
          onSaved={() => void versions.refresh()}
        />
      )}
      <Button onClick={() => void versions.refresh()} disabled={versions.loading}>
        刷新凭据记录
      </Button>
      <NativeDeletionCard
        key={providerId}
        target={{ kind: 'CREDENTIAL', id: providerId, version: provider.version }}
        onChanged={async () => {
          await versions.refresh();
          await onChanged();
        }}
      />
      <AiTable
        data={versions.data}
        loading={versions.loading}
        rowKey="credentialVersion"
        page={page}
        pageSize={pageSize}
        onPage={(next, size) => {
          setPage(next);
          setPageSize(size as 20 | 50 | 100);
        }}
        columns={[
          { title: '凭据版本', dataIndex: 'credentialVersion' },
          { title: '所属配置版本', dataIndex: 'providerConfigVersion' },
          { title: '字段', dataIndex: 'fieldNames', render: fields => fields.join('、') || '无' },
          {
            title: '状态',
            dataIndex: 'state',
            render: (state: NativeCredentialVersionView['state']) => states[state] ?? '待核对'
          },
          {
            title: '写入回执',
            key: 'ack',
            render: (_, row) =>
              row.writeAcknowledged ? '已收到' : row.sendState === 'NOT_STARTED' ? '尚未发送' : '未确认'
          },
          {
            title: '最近查询',
            key: 'observation',
            render: (_, row) => (
              <>
                <div>{presence[row.nativeObservation.presence] ?? '待核对'}</div>
                <Typography.Text type="secondary">{row.nativeObservation.observedAt ?? '尚无记录'}</Typography.Text>
              </>
            )
          },
          {
            title: '引用核查',
            key: 'references',
            render: (_, row) =>
              `业务操作 ${row.references.businessOperations} · 已登记原生模型 ${row.references.nativeModelMappings ?? '未知'} · 运行中引用 ${row.references.runtimeUses ?? '未知'}`
          },
          {
            title: '原操作',
            key: 'operation',
            render: (_, row) => (
              <Button type="link" onClick={() => onOperation(row.operationId)}>
                查看操作
              </Button>
            )
          },
          { title: '更新时间', dataIndex: 'updatedAt' }
        ]}
      />
    </Space>
  );
}
