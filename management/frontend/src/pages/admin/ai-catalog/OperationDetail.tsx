import { Alert, Button, Card, Descriptions, Form, Input, Modal, Space, Spin, Table, Tag, Typography } from 'antd';
import { useState } from 'react';
import type {
  AiAccepted,
  NativeDiagnosticCallSpendObservation,
  NativeModelCheckFacts,
  OperationView,
  RecoveryMode
} from '@/api/enterprise/aiTypes';
import {
  cancelAiOperation,
  cleanupAiNativeModelCheckKey,
  getAiNativeModelCheckFacts,
  getAiOperation,
  recoverAiOperation,
  refreshAiNativeDiagnosticCallSpend,
  refreshAiNativeModelCheckKey
} from '@/api/enterprise/ai';
import { errorText } from '@/api/enterprise/request';
import NativeCredentialEditor, { canResubmitNativeCredential } from './NativeCredentialEditor';
import NativeModelCheckKeyDiagnostic from './NativeModelCheckKeyDiagnostic';
import { nativeDiagnosticLaunchUrl } from './nativeDiagnosticLaunch';
import { reasons } from './labels';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

const states: Record<string, string> = {
  ACCEPTED: '已受理',
  RUNNING: '执行中',
  UNKNOWN: '结果待核对',
  RECOVERY_REQUIRED: '需要显式恢复',
  SUCCEEDED: '已完成',
  FAILED: '执行失败',
  CANCELLED: '已取消'
};
const cleanup: Record<string, string> = {
  NOT_REQUIRED: '无需清理',
  PENDING: '等待清理',
  RUNNING: '清理中',
  CONFIRMED: '清理已确认',
  UNKNOWN: '清理结果待核对',
  FAILED: '清理失败，需恢复'
};
const actions = { RECONCILE: '核对现状', RETRY: '重试原步骤', CLEANUP: '恢复清理', CANCEL: '取消待生效操作' };
type Action = RecoveryMode | 'CANCEL';
function interval(operation: OperationView) {
  const active =
    ['ACCEPTED', 'RUNNING', 'UNKNOWN', 'RECOVERY_REQUIRED'].includes(operation.state) ||
    ['PENDING', 'RUNNING', 'UNKNOWN', 'FAILED'].includes(operation.cleanupState);
  return active ? Math.min(10, Math.max(2, operation.retryAfterSeconds || 2)) * 1000 : 60_000;
}

const diagnosticCases: Record<string, string> = {
  connection: '原生连接',
  chinese: '中文',
  tools_request: '工具请求',
  tools_result: '工具结果',
  multi_turn_first: '多轮首轮',
  multi_turn_second: '多轮续轮',
  streaming: '流式',
  input_limit: '输入超限拒绝'
};
const diagnosticResultStates: Record<string, string> = {
  PASSED: '通过',
  FAILED: '失败',
  CANCELLED: '已取消',
  EXPIRED: '已到期',
  UNKNOWN: '结果待核对',
  NOT_RUN: '未执行'
};
const diagnosticKeyStates: Record<NativeModelCheckFacts['keyState'], string> = {
  NOT_CLAIMED: '未占用签发机会',
  SEND_CLAIMED: '已占用签发机会，结果待核对',
  ACKNOWLEDGED: '原 Key 已登记'
};
const diagnosticVisibility: Record<NativeModelCheckFacts['keyVisibility'], string> = {
  UNOBSERVED: '尚未查回',
  PRESENT: '最近查回存在',
  MISSING: '最近查回缺失',
  UNKNOWN: '最近查回未知'
};
const diagnosticIdentity: Record<NativeModelCheckFacts['keyIdentityState'], string> = {
  NOT_VISIBLE: '没有当前可见 Key',
  UNCONFIRMED: '原 Key 指纹尚未登记',
  MATCHED: '与原 Key 指纹一致',
  CONFLICT: '与原 Key 指纹冲突'
};
const diagnosticCleanup: Record<NativeModelCheckFacts['keyCleanupState'], string> = {
  NOT_REQUIRED: '无需清理',
  PENDING: '等待清理',
  UNKNOWN: '清理结果待核对',
  CONFLICT: '同别名 Key 身份冲突，禁止删除',
  ABSENT_OBSERVED: '最近查回原 Key 已不存在'
};

function NativeModelCheckFactsView({ operation }: { operation: OperationView }) {
  const [refreshingKey, setRefreshingKey] = useState(false);
  const [refreshKeyError, setRefreshKeyError] = useState<string>();
  const [cleaningKey, setCleaningKey] = useState(false);
  const [cleanKeyError, setCleanKeyError] = useState<string>();
  const [spendByCase, setSpendByCase] = useState<Record<string, NativeDiagnosticCallSpendObservation>>({});
  const [refreshingSpendCase, setRefreshingSpendCase] = useState<string>();
  const [spendError, setSpendError] = useState<string>();
  const observed = useAiRead(
    `native-model-check:${operation.id}`,
    () => getAiNativeModelCheckFacts(operation.id),
    value => (['ACCEPTED', 'RUNNING', 'UNKNOWN', 'RECOVERY_REQUIRED'].includes(value.state) ? 5_000 : 60_000)
  );
  const facts = observed.error ? undefined : observed.data;
  const mismatched = facts && (facts.operationId !== operation.id || facts.modelId !== operation.targetId);
  const refreshKey = async () => {
    if (refreshingKey) return;
    setRefreshingKey(true);
    setRefreshKeyError(undefined);
    try {
      await refreshAiNativeModelCheckKey(operation.id);
      await observed.refresh();
    } catch (failure) {
      setRefreshKeyError(errorText(failure));
    } finally {
      setRefreshingKey(false);
    }
  };
  const cleanKey = async () => {
    if (cleaningKey) return;
    setCleaningKey(true);
    setCleanKeyError(undefined);
    try {
      await cleanupAiNativeModelCheckKey(operation.id);
      await observed.refresh();
    } catch (failure) {
      setCleanKeyError(errorText(failure));
    } finally {
      setCleaningKey(false);
    }
  };
  const refreshSpend = async (caseId: string, ordinal: number) => {
    if (refreshingSpendCase || !facts || mismatched) return;
    setRefreshingSpendCase(caseId);
    setSpendError(undefined);
    try {
      const reading = await refreshAiNativeDiagnosticCallSpend(operation.id, caseId);
      if (reading.operationId !== operation.id || reading.caseId !== caseId || reading.ordinal !== ordinal)
        throw new Error('原生费用查回身份与原调用占用不一致');
      setSpendByCase(previous => ({ ...previous, [caseId]: reading }));
    } catch (failure) {
      setSpendError(errorText(failure));
    } finally {
      setRefreshingSpendCase(undefined);
    }
  };
  const cleanupEligible =
    facts &&
    (['SUCCEEDED', 'FAILED', 'CANCELLED', 'UNKNOWN', 'RECOVERY_REQUIRED'].includes(facts.state) ||
      facts.phase === 'CLEANUP' ||
      Date.parse(facts.expiresAt) <= Date.parse(facts.asOf));
  return (
    <Card
      size="small"
      title="原生诊断原始事实"
      style={{ marginTop: 16 }}
      extra={
        <Space>
          <Button onClick={() => void observed.refresh()}>重新读取诊断事实</Button>
          <Button
            loading={refreshingKey}
            disabled={!facts || facts.keyState === 'NOT_CLAIMED' || !!mismatched}
            onClick={() => void refreshKey()}
          >
            查回原生 Key
          </Button>
          <Button
            loading={cleaningKey}
            disabled={
              !facts ||
              !cleanupEligible ||
              facts.keyState === 'NOT_CLAIMED' ||
              facts.keyCleanupState === 'ABSENT_OBSERVED' ||
              !!mismatched
            }
            onClick={() => void cleanKey()}
          >
            清理诊断 Key
          </Button>
        </Space>
      }
    >
      <Alert
        type="info"
        title="发送占用不等于检查通过"
        description="功能结果以已接收的原诊断报告为准。Key 消费及逐项费用是即时原生读数，最终费用与生产资格需分别核验。"
        style={{ marginBottom: 16 }}
      />
      {observed.loading && <Spin />}
      {observed.error && <Alert type="error" title={observed.error} />}
      {refreshKeyError && <Alert type="error" title={refreshKeyError} />}
      {cleanKeyError && <Alert type="error" title={cleanKeyError} />}
      {spendError && <Alert type="error" title={spendError} />}
      {mismatched && <Alert type="error" title="诊断身份与当前操作不一致，无法展示原始事实" />}
      {facts && !mismatched && (
        <>
          {nativeDiagnosticLaunchUrl(operation.id) && (
            <Space wrap style={{ marginBottom: 12 }}>
              <Button href={nativeDiagnosticLaunchUrl(operation.id)}>在桌面打开原检查</Button>
              <Typography.Text type="secondary">请使用同一管理员账户；打开后确认启动，或只查询原结果。</Typography.Text>
            </Space>
          )}
          <Descriptions
            size="small"
            column={{ xs: 1, sm: 2 }}
            items={[
              {
                key: 'check',
                label: '检查编号',
                children: <Typography.Text copyable>{facts.checkId}</Typography.Text>
              },
              {
                key: 'revision',
                label: '映射 / 价格版本',
                children: `${facts.modelRevision} / ${facts.priceRevision}`
              },
              { key: 'deployment', label: '原生部署编号', children: facts.deploymentId },
              { key: 'suite', label: '套件', children: `${facts.suiteId} v${facts.suiteVersion}` },
              { key: 'key', label: '诊断 Key', children: diagnosticKeyStates[facts.keyState] },
              { key: 'visibility', label: '最近 Key 查回', children: diagnosticVisibility[facts.keyVisibility] },
              { key: 'identity', label: '查回 Key 身份', children: diagnosticIdentity[facts.keyIdentityState] },
              { key: 'keyCleanup', label: '诊断 Key 清理', children: diagnosticCleanup[facts.keyCleanupState] },
              { key: 'keyCleanupClaim', label: '删除发送占用', children: facts.keyCleanupClaimedAt ?? '尚未占用' },
              { key: 'budget', label: '诊断 Key 原定上限', children: `¥${facts.maxBudgetCny}` },
              {
                key: 'spend',
                label: '最近原生 Key 消费读数',
                children: facts.nativeSpendObservation
                  ? `${facts.nativeSpendObservation.rawAmount}（币种未核验） · ${facts.nativeSpendObservation.observedAt}`
                  : '无当前读数'
              },
              { key: 'calls', label: '已占用调用槽', children: `${facts.callClaims.length} / ${facts.maxCalls}` },
              { key: 'expires', label: '原期限', children: facts.expiresAt },
              {
                key: 'config',
                label: '配置摘要',
                children: <Typography.Text code>{facts.configDigest}</Typography.Text>
              },
              {
                key: 'cost',
                label: '有效成本摘要',
                children: <Typography.Text code>{facts.effectiveCostDigest}</Typography.Text>
              }
            ]}
          />
          <NativeModelCheckKeyDiagnostic key={facts.operationId} facts={facts} />
          {facts.functionalResult ? (
            <Card size="small" title="诊断功能报告" style={{ marginTop: 16 }}>
              <Alert
                type={facts.functionalResult.state === 'PASSED' ? 'success' : 'warning'}
                title={`功能结果：${diagnosticResultStates[facts.functionalResult.state] ?? '结果待核对'}`}
                description="本报告记录桌面执行的功能结果，生产资格按当前来源单独核对；费用和供应商停止状态分别展示。"
                style={{ marginBottom: 16 }}
              />
              <Descriptions
                size="small"
                column={{ xs: 1, sm: 2 }}
                items={[
                  { key: 'received', label: '报告接收时间', children: facts.functionalResult.receivedAt },
                  { key: 'source', label: '报告来源', children: '受信桌面签名报告' },
                  {
                    key: 'runtime',
                    label: '诊断运行进程',
                    children: facts.functionalResult.runtimeClosed ? '已关闭' : '关闭未确认'
                  },
                  { key: 'claims', label: '报告关联发送占用', children: facts.functionalResult.sendClaimCount },
                  {
                    key: 'binding',
                    label: '报告版本与凭据绑定',
                    children:
                      facts.reportBinding?.state === 'CURRENT'
                        ? '当前绑定匹配（生产资格另行核对）'
                        : facts.reportBinding?.state === 'CHANGED'
                          ? '绑定已变化，需重新检查'
                          : '原绑定无法核对，需重新检查'
                  },
                  { key: 'upstream', label: '实际上游发送次数', children: '未核验' },
                  {
                    key: 'qualification',
                    label: '生产资格',
                    children: facts.functionalResult.productionQualified ? '当前符合资格' : '尚未取得资格'
                  },
                  {
                    key: 'qualificationReasons',
                    label: '资格未通过原因',
                    span: 2,
                    children: facts.functionalResult.qualificationBlockedReasons.length
                      ? facts.functionalResult.qualificationBlockedReasons.map(reason => reasons[reason] ?? reason).join('；')
                      : '无'
                  }
                ]}
              />
              <Table
                size="small"
                pagination={false}
                rowKey="caseId"
                dataSource={facts.functionalResult.cases}
                columns={[
                  {
                    title: '诊断子项',
                    dataIndex: 'caseId',
                    render: (caseId: string) => diagnosticCases[caseId] ?? caseId
                  },
                  {
                    title: '功能结果',
                    dataIndex: 'state',
                    render: (state: string) => (
                      <Tag color={state === 'PASSED' ? 'success' : undefined}>
                        {diagnosticResultStates[state] ?? '结果待核对'}
                      </Tag>
                    )
                  }
                ]}
              />
            </Card>
          ) : (
            <Alert type="info" title="尚未接收诊断功能报告" style={{ marginTop: 16 }} />
          )}
          <Table
            style={{ marginTop: 16 }}
            size="small"
            pagination={false}
            rowKey="ordinal"
            dataSource={facts.callClaims}
            columns={[
              { title: '占用序号', dataIndex: 'ordinal' },
              { title: '子项', dataIndex: 'caseId', render: (caseId: string) => diagnosticCases[caseId] ?? caseId },
              { title: '占用时间', dataIndex: 'claimedAt' },
              {
                title: '本次原生日志查回',
                key: 'spend',
                render: (_, row) => {
                  const reading = spendByCase[row.caseId];
                  if (!reading) return '尚未查回';
                  if (reading.state === 'MISSING') return '本次未找到费用行';
                  if (reading.state === 'UNKNOWN') return '来源待核对';
                  return (
                    <Space direction="vertical" size={0}>
                      <span>
                        {reading.rawAmount}（币种未核验） · {reading.nativeStatus ?? '状态未知'}
                      </span>
                      <Typography.Text copyable>{reading.nativeRequestId}</Typography.Text>
                    </Space>
                  );
                }
              },
              {
                title: '操作',
                key: 'spendRefresh',
                render: (_, row) => (
                  <Button
                    size="small"
                    loading={refreshingSpendCase === row.caseId}
                    disabled={!!refreshingSpendCase}
                    onClick={() => void refreshSpend(row.caseId, row.ordinal)}
                  >
                    查回费用日志
                  </Button>
                )
              }
            ]}
          />
        </>
      )}
    </Card>
  );
}

/** Closing this public progress view only stops observation. Mutations always require an explicit command. */
export default function OperationDetail({
  operationId,
  onBack,
  onChanged
}: {
  operationId: string;
  onBack: () => void;
  onChanged?: () => void | Promise<void>;
}) {
  const observed = useAiRead('operation:' + operationId, () => getAiOperation(operationId), interval);
  const [resubmitting, setResubmitting] = useState<OperationView>();
  const [confirmation, setConfirmation] = useState<{ action: Action; operation: OperationView }>();
  const [form] = Form.useForm<{ reason: string }>();
  const command = useAiCommand<AiAccepted>(async () => {
    form.resetFields();
    setConfirmation(undefined);
    await observed.refresh();
    await onChanged?.();
  });
  const close = () => {
    command.reset();
    form.resetFields();
    setConfirmation(undefined);
  };
  const reread = async () => {
    if (!confirmation) return;
    try {
      const operation = await getAiOperation(operationId);
      command.reset();
      setConfirmation({ ...confirmation, operation });
      if (!operation.allowedActions.includes(confirmation.action))
        command.setError('当前事实已不允许此动作，请关闭后核对进度。');
    } catch (failure) {
      command.setError(errorText(failure));
    }
  };
  const submit = async () => {
    if (!confirmation) return;
    const { reason } = await form.validateFields();
    const { operation, action } = confirmation;
    if (!operation.allowedActions.includes(action)) return;
    await command.execute(commandId =>
      action === 'CANCEL'
        ? cancelAiOperation(operationId, { commandId, reason: reason.trim(), expectedVersion: operation.version })
        : recoverAiOperation(operationId, {
            commandId,
            reason: reason.trim(),
            expectedVersion: operation.version,
            mode: action
          })
    );
  };
  const operation = observed.data;
  return (
    <Card
      title="操作进度"
      extra={
        <Space wrap>
          <Button onClick={onBack}>停止查看并返回</Button>
          <Button onClick={() => void observed.refresh()}>重新读取进度</Button>
        </Space>
      }
    >
      <Typography.Paragraph>
        操作编号：<Typography.Text copyable>{operationId}</Typography.Text>
        。已受理表示后台开始处理，最终结果以当前进度为准。关闭页面不会取消操作。
      </Typography.Paragraph>
      {observed.loading && <Spin />}
      {observed.error && <Alert type="error" title={observed.error} style={{ marginBottom: 16 }} />}
      {operation && (
        <>
          <Descriptions
            column={{ xs: 1, sm: 2 }}
            bordered
            size="small"
            items={[
              { key: 'state', label: '操作状态', children: <Tag>{states[operation.state] ?? operation.state}</Tag> },
              {
                key: 'cleanup',
                label: '清理状态',
                children: cleanup[operation.cleanupState] ?? operation.cleanupState
              },
              {
                key: 'kind',
                label: '操作类型',
                children:
                  operation.kind === 'CREDENTIAL_REPLACE'
                    ? '替换凭据'
                    : operation.kind === 'MODEL_ACTIVATE'
                      ? '模型激活'
                      : operation.kind
              },
              { key: 'version', label: '观察版本', children: operation.version },
              { key: 'target', label: '目标 ID', children: operation.targetId },
              { key: 'updated', label: '更新时间', children: operation.updatedAt },
              { key: 'applied', label: '已应用版本', children: operation.result?.appliedVersion ?? '尚未确认' },
              { key: 'appliedAt', label: '生效时间', children: operation.result?.appliedAt ?? '尚未确认' }
            ]}
          />
          {operation.error && (
            <Alert
              type="warning"
              title={operation.error.message}
              description={operation.error.code}
              style={{ marginTop: 16 }}
            />
          )}
          {operation.kind === 'MODEL_CHECK' && operation.executionBackend === 'LITELLM_DB_API' && (
            <NativeModelCheckFactsView key={operation.id} operation={operation} />
          )}
          <Space wrap style={{ marginTop: 16 }}>
            {canResubmitNativeCredential(operation) && (
              <Button disabled={!!observed.error} onClick={() => setResubmitting(operation)}>
                同值重输凭据
              </Button>
            )}
            {(Object.keys(actions) as Action[])
              .filter(action => operation.allowedActions.includes(action))
              .map(action => (
                <Button
                  key={action}
                  danger={action === 'CANCEL'}
                  disabled={!!observed.error}
                  onClick={() => {
                    command.reset();
                    form.resetFields();
                    setConfirmation({ action, operation });
                  }}
                >
                  {actions[action]}
                </Button>
              ))}
          </Space>
        </>
      )}
      {resubmitting && (
        <NativeCredentialEditor
          operation={resubmitting}
          onClose={() => setResubmitting(undefined)}
          onAccepted={() => {
            void observed.refresh();
            void onChanged?.();
          }}
        />
      )}
      <Modal
        open={!!confirmation}
        title={confirmation ? actions[confirmation.action] : ''}
        onCancel={close}
        destroyOnHidden
        onOk={() => void submit().catch(() => undefined)}
        confirmLoading={command.busy}
        okText="提交显式命令"
        okButtonProps={{
          disabled:
            !!command.pending ||
            command.conflict ||
            !confirmation?.operation.allowedActions.includes(confirmation.action)
        }}
      >
        <Typography.Paragraph>
          操作 {operationId} · 确认版本 {confirmation?.operation.version}
          。该动作按当前事实接续原操作，保留其固定意图。
        </Typography.Paragraph>
        {command.feedback}
        {command.conflict && <Button onClick={() => void reread()}>读取当前版本后重新确认</Button>}
        <Form form={form} layout="vertical" disabled={command.busy || !!command.pending}>
          <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
            <Input.TextArea maxLength={500} rows={3} />
          </Form.Item>
        </Form>
      </Modal>
    </Card>
  );
}
