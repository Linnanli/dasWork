import { Alert, Button, Form, Input, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import type { Draft, DraftFields, Limits, Preview, Validation } from '@/api/enterprise/governanceTypes';
import {
  createPolicy,
  getPolicy,
  previewPolicy,
  publishPolicy,
  savePolicy,
  validatePolicy
} from '@/api/enterprise/governance';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from '../ai-catalog/access';
import AiEditorModal from '../ai-catalog/AiEditorModal';
import { canPublish, isDraft, isValidation, limitLabels, newSampleId, record, version } from './language';
import PolicyFields, { type EditorValues } from './PolicyFields';
import PolicyResults from './PolicyResults';
import { useGovernanceCommand } from './useGovernanceCommand';

function fields(values: EditorValues): DraftFields {
  const limits = structuredClone(values.content.limits);
  if (
    !Object.keys(limitLabels).every(
      key => Number.isSafeInteger(limits[key as keyof Limits]) && Number(limits[key as keyof Limits]) > 0
    )
  )
    throw new Error('请填写全部有限正整数上限');
  return {
    name: values.name.trim(),
    description: values.description ?? '',
    scope: structuredClone(values.scope),
    content: {
      schemaVersion: 1,
      adapter: 'AGT_FLAT_RULES_V1',
      combination: 'DENY_CONFIRM_WARN_ALLOW_V1',
      limits: limits as Limits,
      rules: values.content.rules.map(rule => ({
        ...structuredClone(rule),
        when: Object.fromEntries(
          Object.entries(rule.when ?? {}).filter(([, value]) => value !== undefined && value !== '')
        ),
        confirmation:
          rule.decision === 'CONFIRM' ? { scope: 'operation', ttlSeconds: rule.confirmation!.ttlSeconds } : null
      })),
      samples: values.content.samples.map(sample => ({
        ...structuredClone(sample),
        expectedRuleIds: [...(sample.expectedRuleIds ?? [])]
      }))
    }
  };
}
export default function PolicyEditor({
  draft,
  onClose,
  onSaved
}: {
  draft?: Draft;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [form] = Form.useForm<EditorValues>();
  const [current, setCurrent] = useState(draft);
  const [dirty, setDirty] = useState(!draft);
  const [touched, setTouched] = useState(false);
  const [validation, setValidation] = useState<Validation>();
  const [preview, setPreview] = useState<Preview>();
  const [readBusy, setReadBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [now, setNow] = useState(() => Date.now());
  const generation = useEnterpriseStore(state => state.generation);
  const invalidate = useAiAccess();
  const alive = useRef(true);
  const sequence = useRef(0);
  const command = useGovernanceCommand();
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      sequence.current++;
    };
  }, []);
  useEffect(() => {
    if (!preview) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [preview]);
  const active = () => alive.current && aiSessionCurrent(generation);
  const failure = (cause: unknown) => {
    if (!active()) return;
    if (denied(cause)) invalidate();
    else setError(errorText(cause));
  };
  const resetChecks = () => {
    sequence.current++;
    setValidation(undefined);
    setPreview(undefined);
    setReadBusy(false);
    setError(undefined);
    setNotice(undefined);
  };
  const saved = (result: unknown) => {
    if (!isDraft(result, current?.policyId)) throw new Error('保存结果与当前策略不匹配');
    setCurrent(result);
    form.setFieldsValue(result);
    setDirty(false);
    setTouched(false);
    resetChecks();
    setNotice(`已保存草稿版本 ${result.version}`);
    onSaved();
  };
  const save = async () => {
    const values = await form.validateFields();
    if (!active()) return;
    const input = { ...fields(values), reason: values.reason.trim() };
    const original = current;
    resetChecks();
    await command.execute({
      request: commandId =>
        original
          ? savePolicy(original.policyId, {
              ...input,
              commandId,
              expectedVersion: original.version
            })
          : createPolicy({ ...input, commandId }),
      valid: result =>
        isDraft(result, original?.policyId) && (!original || result.version === String(BigInt(original.version) + 1n)),
      accepted: saved
    });
  };
  const reason = async () => {
    const value = await form.validateFields(['reason']);
    return value.reason.trim();
  };
  const validate = async () => {
    const why = await reason();
    if (!current || dirty || !active()) return;
    const original = current;
    resetChecks();
    await command.execute({
      request: commandId =>
        validatePolicy(original.policyId, {
          commandId,
          reason: why,
          expectedVersion: original.version
        }),
      valid: result => isValidation(result, original),
      accepted: result => {
        setValidation(result as Validation);
        setTouched(false);
      }
    });
  };
  const prepare = async () => {
    if (!current || dirty || !validation || !active()) return;
    const attempt = ++sequence.current;
    const original = current;
    const checked = validation;
    setReadBusy(true);
    setError(undefined);
    setPreview(undefined);
    try {
      const result = await previewPolicy(original.policyId, {
        expectedVersion: original.version,
        validationId: checked.validationId
      });
      if (!active() || attempt !== sequence.current) return;
      if (
        result.policyId !== original.policyId ||
        result.draftVersion !== original.version ||
        result.validationId !== checked.validationId
      )
        throw new Error('预览结果与当前草稿不匹配');
      setPreview(result);
      setNow(Date.now());
    } catch (cause) {
      failure(cause);
    } finally {
      if (active() && attempt === sequence.current) setReadBusy(false);
    }
  };
  const publish = async () => {
    const why = await reason();
    if (
      !active() ||
      !canPublish(current, validation, preview, dirty, Date.now()) ||
      !current ||
      !validation ||
      !preview
    )
      return;
    const original = current;
    const checked = validation;
    const prepared = preview;
    await command.execute({
      request: commandId =>
        publishPolicy(original.policyId, {
          commandId,
          reason: why,
          expectedVersion: original.version,
          validationId: checked.validationId,
          previewId: prepared.previewId
        }),
      valid: result =>
        record(result) &&
        result.policyId === original.policyId &&
        result.draftVersion === original.version &&
        version(result.revision) &&
        result.validationId === checked.validationId &&
        result.digest === prepared.digest,
      accepted: result => {
        const published = result as { revision: string };
        setCurrent({ ...original, currentRevision: published.revision });
        resetChecks();
        setTouched(false);
        setNotice(`服务器已发布版本 ${published.revision}；客户端是否加载请查看加载状态。`);
        onSaved();
      }
    });
  };
  const reread = async () => {
    if (!current || !active()) return;
    const attempt = ++sequence.current;
    setReadBusy(true);
    try {
      const result = await getPolicy(current.policyId);
      if (!active() || attempt !== sequence.current) return;
      if (!isDraft(result, current.policyId)) throw new Error('当前草稿读取结果不匹配');
      setCurrent(result);
      resetChecks();
      setDirty(true);
      command.reset();
      setNotice(`已读取服务器版本 ${result.version}，保留你的输入；请核对后重新保存、校验和预览。`);
    } catch (cause) {
      failure(cause);
    } finally {
      if (active()) setReadBusy(false);
    }
  };
  const empty: Partial<EditorValues> = {
    name: '',
    description: '',
    scope: { subjectType: 'ENTERPRISE', subjectId: '1', actions: [] },
    content: {
      schemaVersion: 1,
      adapter: 'AGT_FLAT_RULES_V1',
      combination: 'DENY_CONFIRM_WARN_ALLOW_V1',
      limits: {},
      rules: [],
      samples: [
        { sampleId: newSampleId(), facts: {}, expectedDecision: 'ALLOW', expectedRuleIds: [] },
        { sampleId: newSampleId(), facts: {}, expectedDecision: 'DENY', expectedRuleIds: [] }
      ]
    },
    reason: ''
  };
  return (
    <AiEditorModal
      title={current ? `编辑治理策略 · ${current.name}` : '新建治理策略草稿'}
      width={1040}
      dirty={dirty || touched}
      pending={command.pending}
      onClose={onClose}
      closeLabel="关闭编辑器"
      footer={
        <Space wrap>
          <Button
            disabled={command.locked || readBusy || command.conflict}
            loading={command.busy}
            onClick={() => void save().catch(failure)}
          >
            保存草稿
          </Button>
          <Button
            disabled={!current || dirty || command.locked || readBusy || command.conflict}
            onClick={() => void validate().catch(failure)}
          >
            运行实际校验
          </Button>
          <Button
            aria-label="预览发布影响"
            disabled={!validation || dirty || command.locked || readBusy || command.conflict}
            loading={readBusy}
            onClick={() => void prepare()}
          >
            预览发布影响
          </Button>
          <Button
            type="primary"
            disabled={
              command.locked || readBusy || command.conflict || !canPublish(current, validation, preview, dirty, now)
            }
            onClick={() => void publish().catch(failure)}
          >
            确认发布新版本
          </Button>
        </Space>
      }
    >
      <Space orientation="vertical" style={{ width: '100%' }} size="middle">
        <Typography.Paragraph>
          {current
            ? `策略 ${current.policyId} · 草稿版本 ${current.version} · 当前发布版本 ${current.currentRevision ?? '尚未发布'}`
            : '新草稿保存后由服务器生成策略编号。规则及样例编号生成后保持不变。'}
        </Typography.Paragraph>
        {command.feedback}
        {error && <Alert type="error" title={error} role="alert" />}
        {notice && <Alert type="info" title={notice} />}
        {current && (
          <Button disabled={readBusy || command.locked} onClick={() => void reread()}>
            读取当前版本并保留输入
          </Button>
        )}
        <Form
          form={form}
          layout="vertical"
          initialValues={{ ...(draft ?? empty), reason: '' }}
          disabled={command.locked || readBusy}
          onValuesChange={changed => {
            setTouched(true);
            setNotice(undefined);
            if (Object.keys(changed).some(key => key !== 'reason')) {
              setDirty(true);
              resetChecks();
            }
            if (changed.scope?.subjectType)
              form.setFieldValue(['scope', 'subjectId'], changed.scope.subjectType === 'ENTERPRISE' ? '1' : undefined);
          }}
        >
          <PolicyFields form={form} />
          <Form.Item
            name="reason"
            label="本次操作原因"
            rules={[{ required: true, whitespace: true, max: 500 }]}
            style={{ marginTop: 24 }}
          >
            <Input.TextArea maxLength={500} rows={2} />
          </Form.Item>
        </Form>
        {dirty && <Typography.Text type="secondary">输入尚未保存，保存后才能校验与预览。</Typography.Text>}
        <PolicyResults validation={validation} preview={preview} />
        {preview && Date.parse(preview.expiresAt) <= now && <Alert type="warning" title="发布预览已过期，请重新预览" />}
      </Space>
    </AiEditorModal>
  );
}
