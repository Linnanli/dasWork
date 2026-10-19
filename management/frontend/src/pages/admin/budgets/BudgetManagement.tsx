import { Alert, Button, Card, Descriptions, Space, Spin } from 'antd';
import { useState } from 'react';
import { getBudgetControl, type BudgetControl } from '@/api/enterprise/budgetManagement';
import type { BudgetScope, CurrentBudgetView } from '@/api/enterprise/budgetTypes';
import { EnterpriseError } from '@/api/enterprise/request';
import { AiAccessContext } from '../ai-catalog/access';
import BudgetEditor from './BudgetEditor';
import BudgetOperation from './BudgetOperation';
import { useBudgetRead } from './useBudgetRead';

export const budgetSyncLabel = (value: string) => ({ UNVERIFIED: '未核验', NOT_STARTED: '尚未发送', UNKNOWN: '未知', ACKNOWLEDGED: '仅收到原生写入回执',
  OBSERVED_WITHOUT_ACK: '本地回读匹配，原写入回执缺失', VERIFIED: '原生写入回执与本地回读匹配' } as Record<string, string>)[value] ?? value;
export default function BudgetManagement({ scope, view, sourceStale, initialOperation, onRefresh, onDenied }: {
  scope: BudgetScope; view: CurrentBudgetView; sourceStale: boolean; initialOperation?: string; onRefresh: () => void; onDenied: () => void;
}) {
  const [editor, setEditor] = useState<BudgetControl>(), [operationId, setOperationId] = useState(initialOperation);
  const control = useBudgetRead(`budget-control:${scope.subjectType}:${scope.subjectId}`, async () => {
    try { return { value: await getBudgetControl(scope), unavailable: false }; }
    catch (failure) {
      if (failure instanceof EnterpriseError && failure.code === 'NATIVE_SUBJECT_NOT_READY' && failure.status === 409) return { value: null, unavailable: true };
      throw failure;
    }
  }, true, kind => { if (kind === 'ACCESS_LOST') onDenied(); });
  const value = control.data?.value;
  const changed = () => { void control.refresh(); onRefresh(); };
  const layer = view.layers.find(item => item.subjectType === scope.subjectType && item.subjectId === scope.subjectId);
  return <AiAccessContext.Provider value={onDenied}>
    <Card title="当前对象调额" extra={<Button onClick={() => void control.refresh()}>刷新调额状态</Button>}>
      {control.loading && <Spin aria-label="读取调额状态" />}
      {control.error && <Alert type="warning" title="调额状态读取失败，暂不能提交" description={control.error} />}
      {control.data?.unavailable && <Alert type="info" title="当前对象尚未完成原生主体关联核对，暂不能调额" />}
      {value && <>
        <Descriptions size="small" column={{ xs: 1, md: 2 }} items={[
          { key: 'write', label: '调额写入核验', children: budgetSyncLabel(value.writeState) },
          { key: 'cache', label: '全部执行缓存采用', children: value.cacheState === 'UNKNOWN' ? '未知，尚无完整采用回执' : value.cacheState },
          { key: 'time', label: '调额核验时间', children: value.observedAt ?? '未知' }
        ]} />
        <Space wrap><Button disabled={!!control.error || sourceStale} onClick={() => setEditor(value)}>调整额度</Button>
          {value.operationId && <Button onClick={() => setOperationId(value.operationId!)}>查看原调额进度</Button>}</Space>
      </>}
    </Card>
    {operationId && <BudgetOperation key={operationId} scope={scope} id={operationId} onClose={() => setOperationId(undefined)} onChanged={changed} onDenied={onDenied} />}
    {editor && <BudgetEditor sourceStale={sourceStale || !!control.error} control={editor} layer={layer} onClose={() => setEditor(undefined)} onDenied={onDenied}
      onAccepted={receipt => { setEditor(undefined); setOperationId(receipt.operationId); changed(); }} />}
  </AiAccessContext.Provider>;
}
