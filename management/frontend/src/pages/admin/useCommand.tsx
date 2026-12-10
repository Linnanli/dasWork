import { Button } from 'antd';
import { useRef, useState } from 'react';
import { queryCommand } from '@/api/enterprise';
import { EnterpriseError, errorText, isUnknownResult } from '@/api/enterprise/request';
import { Feedback } from './common';

export interface CommandRecovery<T> {
  read: (commandId: string) => Promise<T>;
  retryOriginal: false;
}

export function useCommand<T>(
  onSuccess: (result: T) => void | Promise<void>,
  onFailure?: (failure: unknown) => void,
  recovery?: CommandRecovery<T>
) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<string>();
  const [conflict, setConflict] = useState(false);
  const [retryAllowed, setRetryAllowed] = useState(false);
  const original = useRef<{ commandId: string; operation: (commandId: string) => Promise<T> } | undefined>(undefined);
  const recordFailure = (failure: unknown, commandId: string) => {
    onFailure?.(failure);
    setError(errorText(failure));
    setConflict(failure instanceof EnterpriseError && failure.status === 409);
    if (isUnknownResult(failure)) setPending(commandId);
    else {
      original.current = undefined;
      setPending(undefined);
      setRetryAllowed(false);
    }
  };
  const execute = async (operation: (commandId: string) => Promise<T>) => {
    if (busy || pending) return;
    const commandId = crypto.randomUUID();
    original.current = { commandId, operation };
    setBusy(true);
    setError(undefined);
    setConflict(false);
    try {
      await onSuccess(await operation(commandId));
      original.current = undefined;
    } catch (failure) {
      recordFailure(failure, commandId);
    } finally {
      setBusy(false);
    }
  };
  const check = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      const result = recovery ? await recovery.read(pending) : ((await queryCommand(pending)).result as T);
      await onSuccess(result);
      original.current = undefined;
      setPending(undefined);
      setError(undefined);
      setRetryAllowed(false);
    } catch (failure) {
      onFailure?.(failure);
      const absent = failure instanceof EnterpriseError && failure.status === 404;
      setRetryAllowed(absent && !recovery);
      setError(
        absent
          ? recovery
            ? '未查到原操作结果，请保留编号继续查询；不会重发命令。'
            : '未查到已完成记录。可继续查询，或使用原编号和原内容显式重试。'
          : errorText(failure)
      );
    } finally {
      setBusy(false);
    }
  };
  const retry = async () => {
    if (!original.current || !retryAllowed || busy) return;
    const { commandId, operation } = original.current;
    setBusy(true);
    setRetryAllowed(false);
    try {
      await onSuccess(await operation(commandId));
      original.current = undefined;
      setPending(undefined);
      setError(undefined);
    } catch (failure) {
      recordFailure(failure, commandId);
    } finally {
      setBusy(false);
    }
  };
  const reset = () => {
    original.current = undefined;
    setError(undefined);
    setPending(undefined);
    setConflict(false);
    setRetryAllowed(false);
  };
  const feedback = (
    <Feedback error={error}>
      {pending && (
        <>
          <div>
            操作编号：{pending}（关闭前请记录，{recovery ? '可用原编号在本页查询' : '可通过顶部“查询操作”重查'}）
          </div>
          <Button aria-label="查询原操作结果" aria-busy={busy} loading={busy} onClick={() => void check()}>
            查询原操作结果
          </Button>
          {retryAllowed && (
            <Button aria-label="重试原操作（相同编号）" aria-busy={busy} loading={busy} onClick={() => void retry()}>
              重试原操作（相同编号）
            </Button>
          )}
        </>
      )}
    </Feedback>
  );
  return { busy, pending, conflict, execute, feedback, reset, setError, setConflict };
}
