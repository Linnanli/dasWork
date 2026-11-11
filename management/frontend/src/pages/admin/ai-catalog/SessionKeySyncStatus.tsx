import { Alert, Button, Card, Descriptions, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { SubjectType } from '@/api/enterprise/aiTypes';
import type { SessionKeySyncView } from '@/api/enterprise/sessionKeySyncTypes';
import { errorText } from '@/api/enterprise/request';
import { reconcileSessionKeySync } from '@/api/enterprise/sessionKeySync';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from './access';

const failures: Record<string, string> = {
  NATIVE_PERMISSION_WRITE_REJECTED: '原生拒绝了授权更新，请核对管理权限及企业许可',
  NATIVE_RESULT_UNKNOWN: '原生结果尚未确认',
  SESSION_ACCESS_SOURCE_CHANGED: '处理期间授权已变化，请按当前授权核对',
  SESSION_ACCESS_TEAM_PENDING: '部门 Team 写入尚待确认',
  SESSION_ACCESS_OLD_TEAM_IN_USE: '原部门仍有待处理的 Key，暂时保留成员关系',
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
  const teams = value?.teams;
  const incomplete = value && (value.nativeReadbackMatched < value.sessions || (teams && teams.applied < teams.total));
  const anyTargets = value && (value.sessions > 0 || (teams?.total ?? 0) > 0);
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
      {(error || readError) && <Alert type="error" title="授权同步未完成，请核对重试" description={error || readError} />}
      {value && (
        <>
          <Alert
            type={incomplete ? 'error' : 'warning'}
            title={incomplete ? '授权同步未完成，请核对重试' : anyTargets ? '已确认当前授权写入，实际推理仍需验证' : '当前范围暂无同步对象'}
            description="每次手动核对最多处理 8 位员工的会话，并补查最多 8 个部门 Team。"
          />
          {teams && teams.total > 0 && (
            <Descriptions
              size="small"
              column={{ xs: 1, sm: 3 }}
              title="部门 Team 授权"
              items={[
                { key: 'team-total', label: '本范围已绑定部门', children: teams.total },
                { key: 'team-applied', label: '部门授权已确认', children: teams.applied },
                { key: 'team-unknown', label: '部门写入中或结果未知', children: teams.writeUnknown },
                { key: 'team-retry', label: '部门需核对重试', children: teams.retryRequired },
                { key: 'team-pending', label: '部门等待处理', children: teams.pending }
              ]}
            />
          )}
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 3 }}
            style={{ marginTop: 16 }}
            items={[
              { key: 'total', label: '本范围有效会话', children: value.sessions },
              { key: 'matched', label: '当前授权已确认', children: value.nativeReadbackMatched },
              { key: 'identity', label: '原 Key 身份待核对', children: value.keyIdentityUnknown },
              { key: 'unknown', label: '同步中或结果未知', children: value.writeUnknown },
              { key: 'retry', label: '需核对重试', children: value.retryRequired },
              { key: 'pending', label: '等待手动处理', children: value.pending },
              { key: 'at', label: '查询时间', children: value.asOf }
            ]}
          />
          {value.failureCodes.map(code => (
            <Typography.Paragraph key={code}>
              {Object.entries(failures).find(([reason]) => code === reason || code.endsWith(`_${reason}`))?.[1]
                ?? '同步未确认，请核对服务日志'}（{code}）
            </Typography.Paragraph>
          ))}
        </>
      )}
    </Card>
  );
}
