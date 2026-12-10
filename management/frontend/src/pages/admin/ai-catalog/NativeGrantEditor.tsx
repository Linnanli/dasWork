import { Alert, Button, Form, Input, Select, Space, Typography } from 'antd';
import { useState } from 'react';
import { listDepartments, listPeople } from '@/api/enterprise';
import {
  readNativeGrant,
  writeNativeGrant,
  type GrantSubject,
  type NativeGrantRule,
  type NativeGrantView
} from '@/api/enterprise/nativeCatalog';
import GatewayWriteStatus from '../GatewayWriteStatus';
import AiEditorModal from './AiEditorModal';
import { validated } from './catalogForm';
import { useAiCommand } from './useAiCommand';
import { useAiRead } from './useAiRead';

type Model = { value: string; label: string };

export default function NativeGrantEditor({ models, onClose }: { models: Model[]; onClose: () => void }) {
  const [type, setType] = useState<GrantSubject>('ENTERPRISE');
  const [selected, setSelected] = useState<string>();
  const [search, setSearch] = useState('');
  const [version, setVersion] = useState(0);
  const [operation, setOperation] = useState<string>();
  const target = type === 'ENTERPRISE' ? '1' : selected;
  const read = useAiRead(`native-grant:${type}:${target}:${version}`, () =>
    target ? readNativeGrant(type, target) : Promise.resolve(undefined)
  );
  const departments = useAiRead(`native-grants-departments:${type}`, () =>
    type === 'DEPARTMENT' ? listDepartments() : Promise.resolve(undefined)
  );
  const people = useAiRead(`native-grants-people:${type}:${search}`, () =>
    type === 'USER' ? listPeople({ search, page: 1, pageSize: 20 }) : Promise.resolve(undefined)
  );
  const options =
    type === 'DEPARTMENT'
      ? departments.data?.items.map(item => ({ value: item.id, label: `${item.name} · ${item.code}` }))
      : people.data?.items.map(item => ({ value: item.id, label: `${item.name} · ${item.login}` }));
  const accept = (result: NativeGrantView) => {
    setOperation(result.operationId ?? undefined);
    setVersion(current => current + 1);
  };
  return (
    <AiEditorModal title="模型授权" closeLabel="关闭" onClose={onClose} width={630}>
      <Space wrap>
        <Select<GrantSubject>
          aria-label="授权范围"
          value={type}
          style={{ width: 130 }}
          options={[
            { value: 'ENTERPRISE', label: '企业' },
            { value: 'DEPARTMENT', label: '部门' },
            { value: 'USER', label: '员工' }
          ]}
          onChange={value => {
            setType(value);
            setSelected(undefined);
            setOperation(undefined);
            setSearch('');
          }}
        />
        {type !== 'ENTERPRISE' && (
          <Select
            aria-label={type === 'DEPARTMENT' ? '部门' : '员工'}
            value={selected}
            placeholder={type === 'DEPARTMENT' ? '选择部门' : '按姓名或账号搜索'}
            style={{ minWidth: 270 }}
            options={options}
            loading={type === 'DEPARTMENT' ? departments.loading : people.loading}
            showSearch={
              type === 'DEPARTMENT' ? { optionFilterProp: 'label' } : { filterOption: false, onSearch: setSearch }
            }
            onChange={value => {
              setSelected(value);
              setOperation(undefined);
            }}
          />
        )}
      </Space>
      {(read.error || departments.error || people.error) && (
        <Alert type="error" title={read.error ?? departments.error ?? people.error} />
      )}
      {operation ? (
        <GatewayWriteStatus
          id={operation}
          onTerminal={result => {
            if (result.state === 'SUCCEEDED' || result.state === 'FAILED') setVersion(current => current + 1);
          }}
        />
      ) : null}
      {operation && <Button onClick={() => setOperation(undefined)}>查看当前规则</Button>}
      {target && read.data && !operation && (
        <GrantForm
          key={`${type}:${target}:${read.data.rules.version}`}
          target={target}
          type={type}
          source={read.data}
          models={models}
          onSaved={accept}
          refresh={() => void read.refresh()}
        />
      )}
    </AiEditorModal>
  );
}

function GrantForm({
  type,
  target,
  source,
  models,
  onSaved,
  refresh
}: {
  type: GrantSubject;
  target: string;
  source: NativeGrantView;
  models: Model[];
  onSaved: (result: NativeGrantView) => void;
  refresh: () => void;
}) {
  const [form] = Form.useForm<NativeGrantRule & { reason: string }>();
  const mode = Form.useWatch('mode', form) ?? source.rules.mode;
  const command = useAiCommand<NativeGrantView>(onSaved);
  const names = new Map(models.map(item => [item.value, item.label]));
  const saved = [...new Set([...source.rules.allow, ...source.rules.deny])];
  const options = [
    ...models,
    ...saved.filter(id => !names.has(id)).map(value => ({ value, label: `历史模型组 ${value}` }))
  ];
  const submit = async () => {
    const values = await validated(form);
    if (!values) return;
    await command.execute(commandId =>
      writeNativeGrant(type, target, {
        commandId,
        expectedVersion: source.rules.version,
        reason: values.reason.trim(),
        mode: values.mode,
        allow: values.mode === 'EXPLICIT' ? (values.allow ?? []) : [],
        deny: values.deny ?? []
      })
    );
  };
  return (
    <>
      <Typography.Paragraph>
        当前允许 {source.effective.length ? source.effective.map(id => names.get(id) ?? id).join('、') : '无'}
      </Typography.Paragraph>
      {command.feedback}
      {command.conflict && <Button onClick={refresh}>重新读取当前授权</Button>}
      <Form form={form} layout="vertical" initialValues={source.rules} disabled={command.busy || !!command.pending}>
        <Form.Item name="mode" label="允许范围">
          <Select
            disabled={type === 'ENTERPRISE'}
            options={[
              { value: 'EXPLICIT', label: '仅允许已选模型组' },
              { value: 'INHERIT', label: '继承上级范围' }
            ]}
          />
        </Form.Item>
        {mode === 'EXPLICIT' && (
          <Form.Item name="allow" label="允许模型组">
            <Select mode="multiple" showSearch={{ optionFilterProp: 'label' }} options={options} />
          </Form.Item>
        )}
        <Form.Item name="deny" label="拒绝模型组">
          <Select mode="multiple" showSearch={{ optionFilterProp: 'label' }} options={options} />
        </Form.Item>
        <Form.Item name="reason" label="原因" rules={[{ required: true, whitespace: true, max: 500 }]}>
          <Input.TextArea rows={2} maxLength={500} />
        </Form.Item>
        <Button
          type="primary"
          loading={command.busy}
          disabled={!!command.pending || command.conflict}
          onClick={() => void submit()}
        >
          保存授权
        </Button>
      </Form>
    </>
  );
}
