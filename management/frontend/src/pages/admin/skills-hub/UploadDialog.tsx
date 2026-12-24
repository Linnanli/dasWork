import { InboxOutlined } from '@ant-design/icons';
import { Alert, Form, Input, Modal, Select, Typography, Upload } from 'antd';
import type { RcFile } from 'antd/es/upload';
import { useEffect, useMemo, useRef, useState } from 'react';
import { hub, type Entry, type Kind, type Submission } from '@/api/enterprise/skillsHub';
import { errorText } from '@/api/enterprise/request';

export const labels: Record<Kind, string> = { SKILL: 'Skill', PLUGIN: 'Plugin' };
export interface Target { type: Kind; current?: Entry; submission?: Submission }
interface Selection { file: RcFile; manifest?: Pick<Entry, 'name' | 'version'>; issue?: string }
type UploadFields = Pick<Entry, 'name' | 'version' | 'description' | 'tags'>;

export default function UploadDialog({ target, close, done }: { target: Target; close: () => void; done: () => void }) {
  const [form] = Form.useForm<UploadFields>();
  const [selection, setSelection] = useState<Selection>();
  const file = selection?.file;
  const manifest = selection?.manifest;
  const editedDescription = useRef<string | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { type, current, submission } = target;
  const plugin = type === 'PLUGIN';
  const entry = current || submission?.proposal;
  const editText = submission && !file;
  const blocked = !manifest && !editText;
  const nameLocked = !manifest || plugin || !!entry || !!manifest.name;
  const versionLocked = !manifest || !!manifest.version;
  const source = plugin ? 'plugin.json' : 'SKILL.md';
  const initial = useMemo(() => ({
    name: entry?.name ?? '', description: entry?.description ?? '', version: submission?.proposal.version ?? ''
  }), [entry, submission]);
  const selectFile = (next?: RcFile) => {
    setError('');
    setSelection(next && { file: next });
    form.setFieldsValue({ ...initial, description: editedDescription.current ?? initial.description });
  };
  useEffect(() => {
    if (!file) return;
    let active = true;
    void import('./archiveMetadata').then(module => module.readArchiveMetadata(file, type)).then(metadata => {
      if (!active) return;
      if (plugin && !metadata.name) {
        setSelection({ file, issue: 'plugin.json 缺少有效的 name。请修正包内名称后重新选择 ZIP。' });
        return;
      }
      if (entry && metadata.name && metadata.name !== entry.name) {
        setSelection({ file, issue: `当前 ZIP 属于 ${metadata.name}，请选择 ${entry.name} 的${plugin ? '插件包' : ' Skill 包'}。` });
        return;
      }
      form.setFieldsValue({
        name: initial.name || metadata.name,
        version: metadata.version || (entry ? initial.version : '1.0.0'),
        description: editedDescription.current ?? (metadata.description || initial.description)
      });
      setSelection({ file, manifest: metadata });
    }, () => {
      if (active) setSelection({ file, issue: plugin
        ? '未能读取插件清单，请检查 ZIP 中 plugin.json 的位置、格式和版本号。'
        : '未能读取 Skill 清单，请检查 ZIP 中 SKILL.md 的位置、格式、名称和版本。' });
    });
    return () => { active = false; };
  }, [entry, file, form, initial, plugin, type]);

  const submit = async () => {
    if (busy || blocked) return;
    const values = await form.validateFields().catch(() => null);
    if (!values) return;
    if (!file && !submission) { setError('请先选择 ZIP 文件'); return; }
    setBusy(true);
    try {
      if (submission && !file) await hub.revise(submission, values.description || '');
      else if (file) {
        const body = new FormData();
        body.append('type', type);
        body.append('name', values.name);
        body.append('file', file);
        if (values.version) body.append('version', values.version);
        if (values.description) body.append('description', values.description);
        if (values.tags) body.append('tags', values.tags.join(','));
        if (current?.updated_at) body.append('updated', current.updated_at);
        if (submission) {
          body.append('submission', submission.id);
          body.append('revision', String(submission.revision));
        }
        await hub.upload(body);
      }
      done();
    } catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  return <Modal open title={submission ? '编辑提交' : current ? '提交新版本' : '上传到插件中心'}
    onCancel={close} confirmLoading={busy} okText="提交审核" cancelText="取消" onOk={() => void submit()}
    okButtonProps={{ disabled: blocked }} cancelButtonProps={{ disabled: busy }} closable={!busy} mask={{ closable: false }}>
    <Form form={form} layout="vertical" disabled={busy} initialValues={{ ...initial, tags: entry?.tags }}
      onValuesChange={changes => {
        if ('description' in changes) editedDescription.current = changes.description || undefined;
      }}>
      <Form.Item label="类型" htmlFor="upload-kind">
        <Input id="upload-kind" value={labels[type]} disabled />
      </Form.Item>
      <Form.Item label={submission ? '替换 ZIP（可选）' : 'ZIP 文件'} required={!submission}
        extra={selection && !manifest && !selection.issue ? '正在读取 ZIP 清单…' : !file && '选择 ZIP 后自动填写名称、版本和描述。'}>
        <Upload.Dragger accept=".zip" maxCount={1} fileList={file ? [file] : []} beforeUpload={next => {
          if (!next.size || next.size > 10 * 1024 * 1024 || !/\.zip$/i.test(next.name)) {
            selectFile();
            setError('请选择不超过 10 MiB 的有效 ZIP 文件'); return Upload.LIST_IGNORE;
          }
          selectFile(next); return false;
        }} onRemove={() => selectFile()}>
          <InboxOutlined style={{ fontSize: 28 }} /><div>拖放 ZIP 到这里，或点击选择</div>
          <Typography.Text type="secondary">{plugin ? '包含 .codex-plugin/plugin.json 或根目录 plugin.json 的完整插件' : '在根目录包含 SKILL.md 的独立 Skill'} · 最大 10 MiB</Typography.Text>
        </Upload.Dragger>
        {selection?.issue && <Alert type="error" showIcon title={selection.issue} />}
      </Form.Item>
      <Form.Item label="名称" name="name" rules={[{ required: true, pattern: /^[a-z0-9][a-z0-9-]{0,63}$/, message: '请使用与清单一致的小写英文、数字或连字符，最长 64 位' }]}>
        <Input disabled={nameLocked} placeholder={nameLocked ? `从 ${source} 自动读取` : 'SKILL.md 未声明名称，请手动填写'} />
      </Form.Item>
      <Form.Item label="版本" name="version">
        <Input disabled={versionLocked} maxLength={100} placeholder={versionLocked ? `从 ${source} 自动读取` :
          current ? '当前 ' + current.version + '，留空自动递增' : '可选，例如 1.0.0'} />
      </Form.Item>
      <Form.Item label="描述" name="description"><Input.TextArea rows={2} maxLength={2048} disabled={!!entry && type === 'SKILL' && !editText} /></Form.Item>
      <Form.Item label="用途标签" name="tags"><Select mode="tags" tokenSeparators={[',', '，']} disabled={!!editText || (!!entry && type === 'SKILL')} placeholder="输入后按回车" /></Form.Item>
      {error && <Alert type="error" showIcon title={error} />}
      <Typography.Text type="secondary">上传后进入待审。发布前必须通过安全扫描。</Typography.Text>
    </Form>
  </Modal>;
}
