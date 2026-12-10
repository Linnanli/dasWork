import { Alert, Button, Modal, Space, Typography, message } from 'antd';
import { useEffect, useState } from 'react';
import { claimDelivery, getDelivery, type ClaimedDelivery, type DeliveryReference } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { Feedback } from './common';

export default function DeliveryModal({ reference, onClose }: { reference?: DeliveryReference; onClose: () => void }) {
  if (!reference) return null;
  return <DeliveryContent key={reference.deliveryId} reference={reference} onClose={onClose} />;
}

function DeliveryContent({ reference, onClose }: { reference: DeliveryReference; onClose: () => void }) {
  const token = useEnterpriseStore(state => state.token);
  const [claimed, setClaimed] = useState<ClaimedDelivery>();
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [deliveryState, setDeliveryState] = useState<string>();
  const [now, setNow] = useState(() => Date.now());
  const expired = now >= Date.parse(reference.expiresAt);
  useEffect(() => {
    const timer = window.setInterval(() => { setNow(Date.now()); if (Date.now() >= Date.parse(reference.expiresAt)) { setClaimed(undefined); setDeliveryState('EXPIRED'); } }, 1000);
    return () => { clearInterval(timer); };
  }, [reference]);
  const claim = async () => {
    if (!reference || attempted || busy || expired) return;
    setAttempted(true); setBusy(true);
    try { setClaimed(await claimDelivery(reference.deliveryId)); setDeliveryState('CLAIMED'); }
    catch (failure) { setError(errorText(failure)); }
    finally { setBusy(false); }
  };
  const check = async () => {
    if (!reference) return;
    try {
      const state = await getDelivery(reference.deliveryId); setDeliveryState(state.state);
      if (state.state === 'AVAILABLE') { setAttempted(false); setError(undefined); }
      else if (state.state === 'INVALIDATED' || state.state === 'EXPIRED' || state.state === 'UNAVAILABLE') setClaimed(undefined);
    }
    catch (failure) { setError(errorText(failure)); }
  };
  const close = () => { setClaimed(undefined); onClose(); };
  if (!token) return null;
  return <Modal open title="一次性交付凭据" onCancel={close} footer={<Button onClick={close}>关闭并清除本次显示</Button>} destroyOnHidden>
    <Alert type="warning" showIcon title="凭据仅可领取一次" description="请通过受控方式交付本人。关闭后不能重新查看；遗失须在人员详情显式重新生成，使旧凭据失效。" />
    <Typography.Paragraph style={{ marginTop: 12 }}>到期时间：{reference && new Date(reference.expiresAt).toLocaleString('zh-CN')}</Typography.Paragraph>
    <Feedback error={error} />
    {expired || deliveryState === 'EXPIRED' ? <Alert type="error" title="凭据已经到期" /> : claimed ? claimed.items.map(item => <div key={item.userId}>
      <Typography.Text>{item.login} · {item.kind === 'INITIAL' ? '初始密码' : '重置码'}</Typography.Text>
      <pre className="enterprise-credential">{item.credential}</pre>
      <Button onClick={() => void navigator.clipboard.writeText(item.credential).then(() => message.success('已复制，请受控交付')).catch(() => message.error('复制失败，请手动选择本次显示'))}>复制本次凭据</Button>
    </div>) : <Space><Button type="primary" loading={busy} disabled={attempted} onClick={() => void claim()}>领取一次</Button>{attempted && <Button onClick={() => void check()}>查询交付状态</Button>}</Space>}
    {deliveryState && !claimed && <Typography.Paragraph style={{ marginTop: 12 }}>交付状态：{({ AVAILABLE: '尚未领取，可显式领取一次', CLAIMED: '已领取，不能再次查看', EXPIRED: '已到期', INVALIDATED: '已失效，请使用最新凭据', UNAVAILABLE: '无法交付，请在详情显式重新生成' } as Record<string, string>)[deliveryState] || '需要核对'}。查询不会返回凭据。</Typography.Paragraph>}
  </Modal>;
}
