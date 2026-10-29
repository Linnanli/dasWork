import { Alert, Button, Form, Input, Space } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { AiAccepted, NativeDiagnosticPreflight } from '@/api/enterprise/aiTypes';
import { createAiNativeModelCheck, getAiModel, getAiNativeDiagnosticPreflight } from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import { denied, useAiAccess } from './access';
import { nativeDiagnosticBudgetAllowed } from './nativeDiagnosticLaunch';
import { useAiCommand } from './useAiCommand';

/** Explicit bounded command. Acceptance navigates to the original operation; no polling creates commands. */
export default function NativeModelCheckEditor({
  preflight,
  onOperation
}: {
  preflight: NativeDiagnosticPreflight;
  onOperation: (operationId: string) => void;
}) {
  const [form] = Form.useForm<{ reason: string; maxBudgetCny: string }>();
  const submitting = useRef(false);
  const alive = useRef(true);
  const [preparing, setPreparing] = useState(false);
  const invalidate = useAiAccess();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const command = useAiCommand<AiAccepted>(value => onOperation(value.operationId));
  const ready = preflight.state === 'READY' && preflight.blockedReasons.length === 0;
  const submit = async () => {
    if (submitting.current || !ready || command.pending) return;
    submitting.current = true;
    setPreparing(true);
    try {
      const values = await form.validateFields();
      const reason = values.reason.trim(),
        maxBudgetCny = values.maxBudgetCny;
      const [current, model] = await Promise.all([
        getAiNativeDiagnosticPreflight(preflight.modelId, preflight.priceRevision),
        getAiModel(preflight.modelId)
      ]);
      if (
        current.state !== 'READY' ||
        current.blockedReasons.length ||
        current.modelRevision !== preflight.modelRevision ||
        current.configDigest !== preflight.configDigest ||
        current.effectiveCostDigest !== preflight.effectiveCostDigest ||
        !nativeDiagnosticBudgetAllowed(maxBudgetCny, current.diagnosticSubject.maxCheckBudgetCny)
      )
        throw new Error('前置条件或诊断上限已变化，请重新核对后提交。');
      if (!alive.current) return;
      const payload = {
        contractVersion: 'LITELLM_NATIVE_V1',
        executionBackend: 'LITELLM_DB_API',
        reason,
        expectedVersion: model.version,
        modelRevision: current.modelRevision,
        priceRevision: current.priceRevision,
        expiresAt: new Date(Date.now() + 180_000).toISOString(),
        maxBudgetCny
      } as const;
      // An uncertain command retains these exact values, including the original expiry.
      await command.execute(commandId => createAiNativeModelCheck(preflight.modelId, { ...payload, commandId }));
    } catch (failure) {
      if (alive.current) {
        if (denied(failure)) invalidate();
        else command.setError(errorText(failure));
      }
    } finally {
      submitting.current = false;
      if (alive.current) setPreparing(false);
    }
  };
  return (
    <Form form={form} layout="vertical" onFinish={() => void submit()}>
      <Alert
        type="info"
        title="创建受限模型检查"
        description="请先登录并保持 DasWork 桌面打开。原检查有效期三分钟，最多七次模型调用；受理后在操作详情打开桌面并确认启动。费用由原生预算限制，检查通过不自动激活模型。"
      />
      <Form.Item
        name="maxBudgetCny"
        label={`本次费用上限（CNY），最高 ${preflight.diagnosticSubject.maxCheckBudgetCny ?? '未核对'}`}
        rules={[
          { required: true, message: '请输入费用上限' },
          {
            validator: async (_, value) => {
              if (!nativeDiagnosticBudgetAllowed(value ?? '', preflight.diagnosticSubject.maxCheckBudgetCny))
                throw new Error('请输入不超过原定上限的正数，最多两位小数。');
            }
          }
        ]}
      >
        <Input maxLength={9} disabled={!ready || preparing || command.busy || !!command.pending} />
      </Form.Item>
      <Form.Item name="reason" label="检查原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
        <Input.TextArea maxLength={500} disabled={!ready || preparing || command.busy || !!command.pending} />
      </Form.Item>
      <Space>
        <Button
          type="primary"
          htmlType="submit"
          loading={preparing || command.busy}
          disabled={!ready || !!command.pending}
        >
          创建原检查操作
        </Button>
      </Space>
      {command.feedback}
    </Form>
  );
}
