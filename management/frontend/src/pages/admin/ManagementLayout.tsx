import BasicLayout from '@/layouts/BasicLayout';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import EnterpriseLayout from './EnterpriseLayout';

export default function ManagementLayout() {
  const mode = useEnterpriseStore(state => state.deploymentMode);
  return mode === 'ENTERPRISE' ? <EnterpriseLayout /> : <BasicLayout />;
}
