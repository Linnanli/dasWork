import { Alert, Button, Card, Descriptions, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { SubjectType } from '@/api/enterprise/aiTypes';
import type { SessionKeySyncView } from '@/api/enterprise/sessionKeySyncTypes';
import { errorText } from '@/api/enterprise/request';
import { reconcileSessionKeySync } from '@/api/enterprise/sessionKeySync';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';

const failures: Record<string, string> = {
  NATIVE_KEY_UPDATE_REJECTED: '原生拒绝了 Key 更新，请核对管理权限及企业许可',
  NATIVE_KEY_UPDATE_RESULT_UNKNOWN: '原写入结果未知，需查询原发送进程',
  NATIVE_RESULT_UNKNOWN: '原生结果尚未确认',
  SESSION_ACCESS_CHANNEL_CHANGED: '管理通道已变化，需要核对原发送环境',
  SESSION_ACCESS_KEY_ABSENT: '原会话 Key 未查到，需要核对原生状态',
  SESSION_ACCESS_INTERNAL_ERROR: '核对中发生异常，请根据服务日志检查'
};

export default function SessionKeySyncStatus({
  subjectType,
  subjectId,
  value,
  readError,
  loading,
  onRefresh
}: {
  subjectType: SubjectType;
  subjectId: string;
  value?: SessionKeySyncView;
  readError?: string;
  loading: boolean;
  onRefresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const generation = useEnterpriseStore(state => state.generation);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const inFlight = useRef(false);
  const invalidate = useAiAccess();
  const reconcile = async () => {
    if (inFlight.current || !aiSessionCurrent(generation)) return;
    inFlight.current = true;
    setBusy(true);
    setError(undefined);
    try {
      await reconcileSessionKeySync(subjectType, subjectId);
      if (alive.current && aiSessionCurrent(generation)) onRefresh();
    } catch (failure) {
      if (!alive.current || !aiSessionCurrent(generation)) return;
      if (denied(failure)) invalidate();
      else {
        setError(errorText(failure));
        onRefresh();
      }
    } finally {
      inFlight.current = false;
      if (alive.current && aiSessionCurrent(generation)) setBusy(false);
    }
  };
  const incomplete = value && value.nativeReadbackMatched < value.sessions;
  return (
    <Card
      size="small"
      title="会话 Key 授权同步"
      style={{ marginTop: 16 }}
      loading={loading}
      extra={
        <Space>
          <Button disabled={busy || loading} onClick={onRefresh}>
            刷新会话同步状态
          </Button>
          <Button loading={busy} disabled={loading} onClick={() => void reconcile()}>
            核对并重试会话授权
          </Button>
        </Space>
      }
    >
      {(error || readError) && <Alert type="error" title="撤销未完成，请重试" description={error || readError} />}
      {value && (
        <>
          <Alert
            type={incomplete ? 'error' : 'warning'}
            title={incomplete ? '撤销未完成，请重试' : '原生配置回读匹配；网关执行生效尚未验证'}
            description="每次手动核对最多处理 8 把会话 Key，已完成项不重复写入。结果未知时只查询原结果；授权同步失败不会让员工退出。"
          />
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 3 }}
            style={{ marginTop: 16 }}
            items={[
              { key: 'total', label: '本范围有效会话', children: value.sessions },
              { key: 'matched', label: '当前授权回读匹配', children: value.nativeReadbackMatched },
              { key: 'identity', label: '原 Key 身份待核对', children: value.keyIdentityUnknown },
              { key: 'unknown', label: '原写入结果未知', children: value.writeUnknown },
              { key: 'retry', label: '需核对重试', children: value.retryRequired },
              { key: 'pending', label: '等待手动处理', children: value.pending },
              { key: 'at', label: '查询时间', children: value.asOf }
            ]}
          />
          {value.failureCodes.map(code => (
            <Typography.Paragraph key={code}>
              {failures[code] ?? '同步未确认，请核对服务日志'}（{code}）
            </Typography.Paragraph>
          ))}
        </>
      )}
    </Card>
  );
}
