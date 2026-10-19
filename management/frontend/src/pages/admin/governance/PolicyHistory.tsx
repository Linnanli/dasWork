import { Alert, Button, Descriptions, Form, Input, Space, Typography } from 'antd';
import { useState } from 'react';
import type { Draft, Published } from '@/api/enterprise/governanceTypes';
import { copyPolicyVersion, getPolicy, listPolicyHistory } from '@/api/enterprise/governance';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { aiSessionCurrent, denied, useAiAccess } from '../ai-catalog/access';
import AiEditorModal from '../ai-catalog/AiEditorModal';
import AiTable from '../ai-catalog/AiTable';
import { useAiRead } from '../ai-catalog/useAiRead';
import { isDraft, scopeText } from './language';
import { useGovernanceCommand } from './useGovernanceCommand';
export default function PolicyHistory({
  draft,
  initialPublished,
  onClose,
  onCopied
}: {
  draft: Draft;
  initialPublished?: Published;
  onClose: () => void;
  onCopied: (draft: Draft) => void;
}) {
  const [current, setCurrent] = useState(draft);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState<20 | 50 | 100>(20);
  const [selected, setSelected] = useState<Published | undefined>(initialPublished);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string>();
  const [rereading, setRereading] = useState(false);
  const generation = useEnterpriseStore(state => state.generation);
  const invalidate = useAiAccess();
  const read = useAiRead(`governance-history:${draft.policyId}:${page}:${size}`, () =>
    listPolicyHistory(draft.policyId, { page, pageSize: size })
  );
  const command = useGovernanceCommand();
  const copy = async () => {
    if (!selected || !reason.trim() || reason.length > 500 || !aiSessionCurrent(generation)) return;
    const original = current;
    const revision = selected.revision;
    const why = reason.trim();
    await command.execute({
      request: commandId =>
        copyPolicyVersion(original.policyId, {
          commandId,
          reason: why,
          expectedVersion: original.version,
          revision
        }),
      valid: value => isDraft(value, original.policyId) && value.version === String(BigInt(original.version) + 1n),
      accepted: value => onCopied(value as Draft)
    });
  };
  const reread = async () => {
    setRereading(true);
    try {
      const value = await getPolicy(draft.policyId);
      if (!aiSessionCurrent(generation)) return;
      if (!isDraft(value, draft.policyId)) throw new Error('策略读取结果不匹配');
      setCurrent(value);
      setSelected(undefined);
      command.reset();
      setError(`已读取草稿版本 ${value.version}，请重新选择历史版本并核对替换范围。`);
    } catch (cause) {
      if (aiSessionCurrent(generation)) {
        if (denied(cause)) invalidate();
        else setError(errorText(cause));
      }
    } finally {
      setRereading(false);
    }
  };
  return (
    <AiEditorModal
      title={`发布历史 · ${draft.name}`}
      width={1000}
      onClose={onClose}
      pending={command.pending}
      dirty={!!reason}
      closeLabel="关闭历史"
      footer={
        <Button
          type="primary"
          disabled={!selected || !reason.trim() || command.locked || command.conflict || rereading}
          onClick={() => void copy()}
        >
          以此版本创建草稿
        </Button>
      }
    >
      <Space orientation="vertical" style={{ width: '100%' }} size="middle">
        <Alert
          type="info"
          title="历史发布版本只读"
          description={`创建草稿会替换当前草稿版本 ${current.version} 的编辑内容，并生成新的草稿版本；已发布版本保持不变，后续仍需重新校验和预览。`}
        />
        {command.feedback}
        {read.error && <Alert type="error" title={read.error} />}
        {error && <Alert type="warning" title={error} />}
        {command.conflict && (
          <Button disabled={rereading} onClick={() => void reread()}>
            读取当前草稿版本后重新选择
          </Button>
        )}
        <AiTable<Published>
          data={read.data}
          rowKey="revision"
          page={page}
          pageSize={size}
          loading={read.loading}
          onPage={(next, nextSize) => {
            setPage(next);
            setSize(nextSize as 20 | 50 | 100);
          }}
          columns={[
            { title: '发布版本', dataIndex: 'revision' },
            { title: '策略名', dataIndex: 'name' },
            { title: '原草稿版本', dataIndex: 'draftVersion' },
            { title: '发布时间', dataIndex: 'publishedAt' },
            { title: '适用主体', render: (_, item) => scopeText(item.scope) },
            {
              title: '操作',
              render: (_, item) => (
                <Button disabled={command.locked || command.conflict || rereading} onClick={() => setSelected(item)}>
                  选择版本 {item.revision}
                </Button>
              )
            }
          ]}
        />
        {selected && (
          <>
            <Descriptions
              column={1}
              size="small"
              items={[
                { key: 'revision', label: '选定发布版本', children: selected.revision },
                {
                  key: 'digest',
                  label: '原摘要',
                  children: <Typography.Text style={{ overflowWrap: 'anywhere' }}>{selected.digest}</Typography.Text>
                },
                { key: 'description', label: '原说明', children: selected.description }
              ]}
            />
            <details>
              <summary>查看原发布文档（只读）</summary>
              <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                {JSON.stringify(selected.document, null, 2)}
              </pre>
            </details>
            <Form layout="vertical">
              <Form.Item label="创建草稿原因" required>
                <Input.TextArea
                  aria-label="创建草稿原因"
                  maxLength={500}
                  rows={2}
                  value={reason}
                  disabled={command.locked || rereading}
                  onChange={event => setReason(event.target.value)}
                />
              </Form.Item>
            </Form>
          </>
        )}
      </Space>
    </AiEditorModal>
  );
}
