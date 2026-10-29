import { Alert, Button, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { createUsageExport, downloadUsageExport, getUsageExport } from '@/api/enterprise/usage';
import type { UsageExport, UsageOverview } from '@/api/enterprise/usageTypes';
import { errorText, isUnknownResult } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { saveBlob } from '@/utils/download';
import { aiSessionCurrent, denied, useAiAccess } from '../ai-catalog/access';

/** Losing a create acknowledgement exposes only a read of the same snapshot, never an automatic second POST. */
export default function UsageExportControl({ snapshot }: { snapshot: UsageOverview }) {
  const generation = useEnterpriseStore(s => s.generation), loseAccess = useAiAccess();
  const [file, setFile] = useState<UsageExport>();
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false), [error, setError] = useState<string>();
  const alive = useRef(true), locked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const current = () => alive.current && aiSessionCurrent(generation);
  const run = async (action: 'create' | 'check' | 'download') => {
    if (locked.current || !current()) return;
    locked.current = true; setBusy(true); setError(undefined);
    try {
      if (action === 'download' && file) {
        const blob = await downloadUsageExport(file);
        if (current()) saveBlob(blob, file.filename);
      } else {
        const value = action === 'create' ? await createUsageExport(snapshot) : await getUsageExport(snapshot);
        if (current()) { setFile(value); setUncertain(false); }
      }
    } catch (failure) {
      if (!current()) return;
      setFile(undefined); setError(errorText(failure));
      setUncertain(true);
      if (denied(failure)) loseAccess();
      if (action === 'create' && isUnknownResult(failure)) setError('导出结果待确认，请核对原导出；不会自动重新生成。');
    } finally { locked.current = false; if (current()) setBusy(false); }
  };
  return <section aria-label="统计 CSV 导出">
    <Space wrap>
      {!file && !uncertain && <Button disabled={snapshot.exportSnapshot.state !== 'AVAILABLE'} loading={busy} onClick={() => void run('create')}>生成当前查询 CSV</Button>}
      {uncertain && <Button loading={busy} onClick={() => void run('check')}>核对原导出</Button>}
      {file && <Button loading={busy} onClick={() => void run('download')}>下载当前查询 CSV</Button>}
      <Typography.Text type="secondary">包含总计、日记录和未核验说明；最多 10000 行，有效期最多 24 小时，统计到期可能更早。</Typography.Text>
    </Space>
    {snapshot.exportSnapshot.state === 'UNAVAILABLE' && <Alert type="info" title="当前查询暂不可导出，请刷新统计或联系部署负责人" />}
    {file && <Typography.Paragraph>本次导出：{file.rowCount} 行；到期时间：{file.expiresAt}</Typography.Paragraph>}
    {error && <Alert type="warning" title={error} />}
  </section>;
}
