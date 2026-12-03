import { history } from '@umijs/max';
import { Alert, Button, Result } from 'antd';
import { useState } from 'react';
import { getCatalogOwner } from '@/api/enterprise/nativeCatalog';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { AiAccessContext } from './access';
import NativeCatalogPage from './NativeCatalogPage';
import { useAiRead } from './useAiRead';
import './models.less';

function AiAccessBoundary() {
  const [lost, setLost] = useState(false);
  return lost ? (
    <Result
      status="403"
      title="模型管理权限或会话已失效"
      subTitle="详情和表单输入已清除，请重新登录核对权限。"
      extra={<Button onClick={() => history.push('/admin/login')}>重新登录</Button>}
    />
  ) : (
    <AiAccessContext.Provider value={() => setLost(true)}>
      <CatalogOwnershipBoundary />
    </AiAccessContext.Provider>
  );
}

function CatalogOwnershipBoundary() {
  const ownership = useAiRead('catalog-owner', getCatalogOwner);
  const refresh = () => void ownership.refresh();
  if (!ownership.data) return ownership.error ?
    <Alert type="error" title={ownership.error} action={<Button onClick={refresh}>重新读取</Button>} /> :
    <span role="status">正在读取模型目录</span>;
  return <NativeCatalogPage ownership={ownership.data} onOwnerChanged={refresh} />;
}

export default function AiModelsPage() {
  const identity = useEnterpriseStore(state => state.identity);
  const generation = useEnterpriseStore(state => state.generation);
  if (identity?.role !== 'ENTERPRISE_ADMIN' || identity.purpose !== 'NORMAL' || identity.state !== 'ACTIVE')
    return <Result status="403" title="仅企业管理员可以管理模型和凭证" />;
  return <AiAccessBoundary key={generation} />;
}
