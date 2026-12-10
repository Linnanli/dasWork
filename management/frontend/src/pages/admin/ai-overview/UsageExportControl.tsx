import { Alert, Button, Select, Space, Typography } from 'antd';
import { useEffect, useRef, useState } from 'react';
import { exportNativeUsageCsv } from '@/api/enterprise/nativeUsageCsv';
import type { NativeUsageGrouping } from '@/api/enterprise/nativeUsageCsvTypes';
import type { UsageRange } from '@/api/enterprise/usageTypes';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { saveBlob } from '@/utils/download';
import { aiSessionCurrent, denied, useAiAccess } from '../ai-catalog/access';

/** Unmount on date/session changes so a late file cannot be downloaded under a different query or identity. */
export default function UsageExportControl({ range }: { range: UsageRange }) {
  const generation = useEnterpriseStore(s => s.generation), loseAccess = useAiAccess();
  const [grouping, setGrouping] = useState<NativeUsageGrouping>('daily');
  const [busy, setBusy] = useState(false), [error, setError] = useState<string>();
  const alive = useRef(true), locked = useRef(false);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const current = () => alive.current && aiSessionCurrent(generation);
  const run = async () => {
    if (locked.current || !current()) return;
    locked.current = true; setBusy(true); setError(undefined);
    try {
      const file = await exportNativeUsageCsv(range, grouping);
      if (current()) saveBlob(file.blob, file.filename);
    } catch (failure) {
      if (!current()) return;
      setError(errorText(failure)); if (denied(failure)) loseAccess();
    } finally { locked.current = false; if (current()) setBusy(false); }
  };
  return <section aria-label="统计 CSV 导出">
    <Space wrap>
      <Select aria-label="原生 CSV 分组" value={grouping} disabled={busy} onChange={value => { setGrouping(value); setError(undefined); }}
        options={[{ value: 'daily', label: '按日' }, { value: 'daily_with_models', label: '按日、模型' }]} style={{ width: 160 }} />
      <Button loading={busy} onClick={() => void run()}>导出原生 CSV</Button>
      <Typography.Text type="secondary">当前企业及日期范围；最多 10000 数据行、4 MiB。失败后可重新导出。</Typography.Text>
    </Space>
    <Typography.Paragraph type="secondary">文件保留原生字段和值，可能与之前读取的统计不同。金额币种、日期日界及记录完整性尚未核验。</Typography.Paragraph>
    {error && <Alert type="warning" title={error} />}
  </section>;
}
