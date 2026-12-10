import { DownloadOutlined, UploadOutlined } from '@ant-design/icons';
import { Alert, Button, Form, Input, Select, Space, Steps, Table, Typography, Upload } from 'antd';
import { useEffect, useState } from 'react';
import { commitImport, getImport, importCapacity, importErrors, importTemplate, previewImport, type DeliveryReference, type ImportCapacity, type ImportKind, type ImportPreview, type ImportResult } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import { saveBlob } from '@/utils/download';
import { EditModal, Feedback } from './common';
import { useCommand } from './useCommand';
import GatewayWriteStatus from './GatewayWriteStatus';

export default function ImportModal({ open, onClose, onSuccess, onDelivery, departmentOnly = false }: { open: boolean; onClose: () => void; onSuccess: () => void | Promise<void>; onDelivery: (reference: DeliveryReference) => void; departmentOnly?: boolean }) {
  const [capacity, setCapacity] = useState<ImportCapacity>();
  const [kind, setKind] = useState<ImportKind>(departmentOnly ? 'DEPARTMENTS' : 'PEOPLE');
  const [mode, setMode] = useState<'ADD' | 'UPDATE' | 'UPSERT'>();
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<ImportPreview>();
  const [result, setResult] = useState<ImportResult>();
  const [operationId, setOperationId] = useState<string>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();
  const [now, setNow] = useState(() => Date.now());
  const [form] = Form.useForm<{ reason: string }>();
  const command = useCommand<ImportResult>(async value => { setResult(value); await onSuccess(); });
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    if (!result && preview?.state !== 'COMMITTING' && !command.pending) { setFile(undefined); setPreview(undefined); setError(undefined); setMode(undefined); form.resetFields(); command.reset(); }
    void importCapacity().then(value => { if (alive) setCapacity(value); }).catch(failure => { if (alive) setError(errorText(failure)); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, form]);
  useEffect(() => { if (!open) return undefined; const timer = window.setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [open]);
  const available = capacity?.configured && capacity.validated;
  const committing = preview?.state === 'COMMITTING';
  const previewExpired = !committing && !!preview?.expiresAt && now >= Date.parse(preview.expiresAt);
  const deliveryItems = result?.items ?? preview?.progress?.items;
  const resultCounts = result?.counts;
  const downloadTemplate = async () => { try { saveBlob(await importTemplate(kind), kind === 'PEOPLE' ? 'people-template.xlsx' : 'departments-template.xlsx'); } catch (failure) { setError(errorText(failure)); } };
  const validate = async () => {
    if (!file || !mode) { setError('请选择文件及新增或更新模式'); return; }
    setChecking(true); setError(undefined); setResult(undefined); command.reset();
    try { setPreview(await previewImport(file, kind, mode)); }
    catch (failure) { setError(errorText(failure)); }
    finally { setChecking(false); }
  };
  const submit = async () => {
    if (!preview || !['VALIDATED', 'INVALID', 'STALE', 'COMMITTING'].includes(preview.state) || previewExpired) return;
    const values = await form.validateFields();
    await command.execute(commandId => commitImport(preview.batchId, { commandId, expectedVersion: preview.version, reason: values.reason.trim() }));
  };
  const reload = async () => {
    if (!preview) return;
    try { const value = await getImport(preview.batchId); setPreview(value); if (value.result) { setResult(value.result); await onSuccess(); } }
    catch (failure) { setError(errorText(failure)); }
  };
  const changeInput = () => { setPreview(undefined); setResult(undefined); setOperationId(undefined); command.reset(); };
  const rowStates: Record<string, string> = { SAVED: '已保存', FAILED: '失败', FAILED_RESTORED: '失败已恢复', PENDING: '同步中', REVIEW_REQUIRED: '待核对' };
  const rowColumns = [
    { title: '行号', dataIndex: 'rowNumber', width: 70 }, { title: '动作', dataIndex: 'action', width: 100 }, { title: '对象', dataIndex: 'object', width: 140 },
    { title: '之前', dataIndex: 'before', render: (value: unknown) => <pre style={{ whiteSpace: 'pre-wrap', maxWidth: 260 }}>{JSON.stringify(value, null, 2)}</pre> },
    { title: '之后', dataIndex: 'after', render: (value: unknown) => <pre style={{ whiteSpace: 'pre-wrap', maxWidth: 260 }}>{JSON.stringify(value, null, 2)}</pre> },
    { title: '结果', dataIndex: 'state', render: (value: string, row: { operationId?: string }) => row.operationId
      ? <Button type="link" onClick={() => setOperationId(row.operationId)}>{rowStates[value]}</Button> : rowStates[value] || '待处理' },
    { title: '错误', dataIndex: 'errors', render: (items: Array<{ code: string; message: string }>) => items.map((item, index) => <div key={index}>{item.message}</div>) }
  ];
  return <EditModal open={open} title="XLSX 导入" width={1040} dirty={(!!file && !result) || !!command.pending} onCancel={onClose} footer={null}>
    <Steps size="small" current={result ? 4 : committing ? 3 : preview ? 2 : file ? 1 : 0} items={[{ title: '模板与文件' }, { title: '校验' }, { title: '预览' }, { title: '逐行保存' }, { title: '结果' }]} />
    <Feedback error={error} />{command.feedback}
    {!available && <Alert type="warning" title="上传容量未配置或尚未验证" description="当前禁止上传，请由部署负责人完成容量配置与验证。" />}
    {capacity && <Typography.Paragraph style={{ marginTop: 12 }}>允许文件：仅 .xlsx；最大 {capacity.maxBytes ? (capacity.maxBytes / 1024 / 1024).toFixed(1) : '未配置'} MiB、{capacity.maxRows || '未配置'} 行。超限会被拒绝，不能截断。</Typography.Paragraph>}
    <Space wrap style={{ marginBottom: 12 }}>
      <Select aria-label="导入对象" disabled={checking || command.busy || !!command.pending || committing} value={kind} onChange={value => { setKind(value); setFile(undefined); changeInput(); }} options={departmentOnly ? [{ value: 'DEPARTMENTS', label: '部门 departments' }] : [{ value: 'PEOPLE', label: '员工 people' }, { value: 'DEPARTMENTS', label: '部门 departments' }]} />
      <Select aria-label="导入模式" placeholder="明确选择新增或更新" style={{ width: 190 }} disabled={checking || command.busy || !!command.pending || committing} value={mode} onChange={value => { setMode(value); changeInput(); }} options={[{ value: 'ADD', label: '仅新增' }, { value: 'UPDATE', label: '仅更新' }, { value: 'UPSERT', label: '新增并更新已存在用户' }]} />
      <Button icon={<DownloadOutlined />} onClick={() => void downloadTemplate()}>下载本类模板</Button>
    </Space>
    <Alert type="info" title={kind === 'PEOPLE' ? '工作表 people：login/name/departmentCode 必填，jobNumber/email/phoneNumber/gender/remark 选填' : '工作表 departments：code/name 必填，parentCode 选填'} description="第一行必须为固定字段名，标识单元格使用文本保留前导零；其他字段报错，不接受角色或密码列。更新中的空选填字段保留原值，清空请到单条编辑。" />
    <Upload accept=".xlsx" maxCount={1} disabled={!available || checking || command.busy || !!command.pending || !!result || committing} fileList={file ? [{ uid: 'selected', name: file.name, status: 'done' }] : []} beforeUpload={value => {
      if (!/\.xlsx$/i.test(value.name)) { setError('仅接受 .xlsx 文件'); return Upload.LIST_IGNORE; }
      if (!capacity || value.size > capacity.maxBytes) { setError('文件超过允许的字节数'); return Upload.LIST_IGNORE; }
      setFile(value); changeInput(); setError(undefined); return false;
    }} onRemove={() => { setFile(undefined); changeInput(); }}><Button icon={<UploadOutlined />} style={{ marginTop: 12 }}>选择 XLSX 文件</Button></Upload>
    <Space style={{ marginTop: 12 }}><Button loading={checking} disabled={!file || !mode || !available || command.busy || !!command.pending || !!result || committing} onClick={() => void validate()}>读取文件并预览</Button>{preview && <Button onClick={() => void reload()}>查询此批次</Button>}</Space>
    {preview && <>
      {(preview.state === 'EXPIRED' || (previewExpired && !result)) && <Alert type="warning" title={preview.state === 'STALE' ? '组织已发生变化，预览失效' : '预览已过期'} description="请重新上传文件，当前不能提交。" />}
      <Typography.Paragraph style={{ marginTop: 16 }}>批次 {preview.batchId} · 新增 {preview.counts.added} · 更新 {preview.counts.updated} · 调岗 {preview.counts.moved} · 错误 {preview.counts.errors}</Typography.Paragraph>
      {preview.progress && <Alert type="info" title={`已处理 ${preview.progress.processedRows}/${preview.progress.totalRows} 行，成功 ${preview.progress.counts.added + preview.progress.counts.updated}，失败 ${preview.progress.counts.errors}`} description="已保存的行和凭据交付记录会保留。可查询进度并继续处理剩余行，预览到期不会阻断此批次。" />}
      <Table<{ rowNumber: number; object: string; action?: string; state?: string; operationId?: string; before?: unknown; after?: unknown; errors: Array<{ code: string; message: string }> }> size="small" rowKey="rowNumber" dataSource={result ? result.rows : preview.rows} columns={rowColumns} pagination={{ pageSize: 20 }} scroll={{ x: 900 }} />
      {operationId && <GatewayWriteStatus key={operationId} id={operationId} onTerminal={() => void reload()} />}
      {preview.counts.errors > 0 && !result && <Alert type="warning" title="预览中有错误；导入时逐行重新校验，通过的行保存，失败行不影响其他行。" />}
      <Button onClick={() => void importErrors(preview.batchId).then(blob => saveBlob(blob, `import-errors-${preview.batchId}.csv`)).catch(failure => setError(errorText(failure)))}>下载行错误报告</Button>
      {!result && <Form form={form} layout="vertical" style={{ marginTop: 12 }}><Form.Item name="reason" label="导入原因" rules={[{ required: true, whitespace: true, max: 500 }]}><Input.TextArea maxLength={500} rows={2} disabled={command.busy || !!command.pending} /></Form.Item><Alert type="info" title="按文件顺序逐行保存，成功行会保留。部门文件请将上级放在下级之前。" style={{ marginBottom: 12 }} /><Button type="primary" loading={command.busy} disabled={!!command.pending || command.conflict || previewExpired} onClick={() => void submit().catch(() => undefined)}>{committing ? '继续导入此批次' : '逐行导入此文件'}</Button></Form>}
      {command.conflict && <Alert type="warning" title="请核对操作结果或重新上传失败行；已保存的行会保留" />}
    </>}
    {resultCounts && <>
      <Alert
        type={resultCounts.errors || resultCounts.reviewRequired ? 'warning' : resultCounts.pending ? 'info' : 'success'}
        title={`${resultCounts.pending ? '导入正在同步' : resultCounts.reviewRequired ? '导入结果待核对' : '导入完成'}：成功 ${resultCounts.added + resultCounts.updated}，失败 ${resultCounts.errors}；新增 ${resultCounts.added}，更新 ${resultCounts.updated}，调岗 ${resultCounts.moved}`}
        description={!!(resultCounts.pending || resultCounts.failedRestored || resultCounts.reviewRequired) && `网关同步中 ${resultCounts.pending ?? 0}，失败已恢复 ${resultCounts.failedRestored ?? 0}，待核对 ${resultCounts.reviewRequired ?? 0}`}
      />
      <Button onClick={() => { changeInput(); setFile(undefined); setMode(undefined); form.resetFields(); }}>开始另一批导入</Button>
    </>}
    {deliveryItems && deliveryItems.length > 0 && <Table rowKey="id" size="small" dataSource={deliveryItems} pagination={{ pageSize: 20 }} columns={[{ title: '账号/部门代码', render: (_, row) => row.login || row.code || row.id }, { title: '凭据交付', render: (_, row) => row.deliveryId && row.expiresAt ? <Button onClick={() => { onClose(); onDelivery({ deliveryId: row.deliveryId!, expiresAt: row.expiresAt! }); }}>单独领取一次</Button> : '无需交付' }]} />}
  </EditModal>;
}
