import { Alert, Button, Space } from 'antd';
import { useLayoutEffect, useRef, useState } from 'react';
import { queryCommand } from '@/api/enterprise';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, useAiAccess } from '../ai-catalog/access';
import { governanceCommand, type CommandState } from './governanceCommand';
export function useGovernanceCommand() {
  const generation = useEnterpriseStore(state => state.generation);
  const invalidate = useAiAccess();
  const controller = useRef<ReturnType<typeof governanceCommand> | undefined>(undefined);
  const [state, setState] = useState<CommandState>({
    busy: false,
    conflict: false,
    retryAllowed: false
  });
  useLayoutEffect(() => {
    const active = governanceCommand({
      current: () => aiSessionCurrent(generation),
      nextId: () => crypto.randomUUID(),
      query: queryCommand,
      changed: setState,
      denied: invalidate
    });
    controller.current = active;
    return () => {
      active.stop();
      if (controller.current === active) controller.current = undefined;
    };
  }, [generation, invalidate]);
  return {
    ...state,
    locked: state.busy || !!state.pending,
    execute: (operation: Parameters<ReturnType<typeof governanceCommand>['execute']>[0]) =>
      controller.current?.execute(operation),
    reset: () => controller.current?.reset(),
    feedback: (
      <Space orientation="vertical" style={{ width: '100%' }}>
        {state.error && <Alert type="error" title={state.error} role="alert" />}
        {state.pending && (
          <Alert
            type="warning"
            title="操作结果待确认"
            description={
              <Space orientation="vertical">
                <span>操作编号：{state.pending}；关闭前请记录，可通过顶部“查询操作”找回。</span>
                <Space wrap>
                  <Button loading={state.busy} onClick={() => void controller.current?.check()}>
                    查询原操作结果
                  </Button>
                  {state.retryAllowed && (
                    <Button disabled={state.busy} onClick={() => void controller.current?.retry()}>
                      重试原操作（相同编号）
                    </Button>
                  )}
                </Space>
              </Space>
            }
          />
        )}
      </Space>
    )
  };
}
