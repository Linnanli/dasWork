import { Alert, Button, ConfigProvider, Space } from 'antd';
import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { OperationView } from '@/api/enterprise/aiTypes';
import { getAiOperation, recoverAiOperation } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { useAiRead } from './ai-catalog/useAiRead';

export default function GatewayWriteStatus({
  id,
  onTerminal
}: {
  id: string;
  onTerminal?: (operation: OperationView) => void;
}) {
  const [error, setError] = useState<string>();
  const [checking, setChecking] = useState(false);
  const read = useAiRead(
    'gateway-write:' + id,
    () => getAiOperation(id),
    value => (inProgress(value) ? (value.retryAfterSeconds || 2) * 1000 : 60_000)
  );
  const operation = read.data;
  const retryLabel = operation?.phase === 'RESTORING' ? '继续恢复业务资料' : '重试未发送的网关写入';
  const terminal = useEffectEvent((value: OperationView) => onTerminal?.(value));
  const reported = useRef<string>(undefined);
  useEffect(() => {
    if (!operation || inProgress(operation)) return;
    const receipt = operation.id + ':' + operation.version;
    if (reported.current !== receipt) {
      reported.current = receipt;
      terminal(operation);
    }
  }, [operation]);

  const recover = async (mode: 'RECONCILE' | 'RETRY') => {
    if (!operation) return;
    setChecking(true);
    try {
      await recoverAiOperation(id, {
        mode,
        commandId: crypto.randomUUID(),
        reason: mode === 'RETRY' ? retryLabel : '查询业务写入生效结果',
        expectedVersion: operation.version
      });
      setError(undefined);
      await read.refresh();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setChecking(false);
    }
  };

  const state = operation?.state;
  const review = state === 'UNKNOWN' || state === 'RECOVERY_REQUIRED';
  const label =
    state === 'SUCCEEDED'
      ? '保存成功'
      : state === 'FAILED'
        ? '保存失败，已恢复'
        : review
          ? '写入结果待核对'
          : operation?.phase === 'COMPENSATING'
            ? '正在恢复原有资料和权限'
            : '正在同步网关权限';
  const message = error ?? read.error;
  return (
    <ConfigProvider componentDisabled={false}>
      <Alert
        type={state === 'SUCCEEDED' ? 'success' : state === 'FAILED' ? 'error' : review ? 'warning' : 'info'}
        title={label}
        description={
          <Space direction="vertical" size="small">
            <span>操作编号 {id}</span>
            {operation?.writeRecovery?.compensationId && <span>补偿操作 {operation.writeRecovery.compensationId}</span>}
            {review && operation?.error && <span>原因 {operation.error.code}</span>}
            {message && <span>{message}</span>}
            {(message || review) && (
              <Button
                size="small"
                onClick={() => {
                  setError(undefined);
                  void read.refresh();
                }}
              >
                刷新操作状态
              </Button>
            )}
            {operation?.allowedActions.includes('RECONCILE') && (
              <Button size="small" loading={checking} onClick={() => void recover('RECONCILE')}>
                核对网关结果
              </Button>
            )}
            {operation?.allowedActions.includes('RETRY') && (
              <Button size="small" loading={checking} onClick={() => void recover('RETRY')}>
                {retryLabel}
              </Button>
            )}
            {review && operation?.writeRecovery?.compensationId && (
              <GatewayWriteStatus id={operation.writeRecovery.compensationId} onTerminal={() => void read.refresh()} />
            )}
          </Space>
        }
      />
    </ConfigProvider>
  );
}

function inProgress(operation: OperationView) {
  return operation.state === 'ACCEPTED' || operation.state === 'RUNNING';
}
