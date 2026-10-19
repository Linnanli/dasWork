import { PageContainer, ProTable, type ProColumns } from '@ant-design/pro-components';
import { history } from '@umijs/max';
import { Alert, Button, Tag } from 'antd';
import { enterpriseRoles } from '@/api/enterprise';
import type { EnterpriseRole } from '@/stores/enterpriseStore';
import { roleLabels } from './common';

interface FixedRole { id: string; role: EnterpriseRole; name: string; memberCount: number }
const scopes: Record<EnterpriseRole, string> = { ENTERPRISE_ADMIN: '全企业及系统管理', DEPARTMENT_ADMIN: '独立授权的部门范围，只读用户管理', EMPLOYEE: '客户端业务，无后台管理权限' };

export default function EnterpriseRolesPage() {
  const columns: ProColumns<FixedRole>[] = [
    { title: '角色名称', dataIndex: 'role', render: (_, row) => roleLabels[row.role] },
    { title: '权限字符', dataIndex: 'role' },
    { title: '账号数量', dataIndex: 'memberCount' },
    { title: '管理范围', dataIndex: 'scope', render: (_, row) => scopes[row.role] },
    { title: '状态', dataIndex: 'status', render: () => <Tag color="green">固定角色</Tag> },
    { title: '操作', valueType: 'option', render: (_, row) => <Button type="link" onClick={() => history.push(`/system/user?role=${row.role}`)}>查看人员与授权</Button> }
  ];
  return <PageContainer title="角色管理">
    <Alert type="info" showIcon title="使用三个固定业务角色" description="在人员详情中分配角色和独立管理范围；授权变更需填写原因并核对版本。" style={{ marginBottom: 16 }} />
    <ProTable<FixedRole> rowKey="id" columns={columns} search={false} pagination={false} toolbar={{ title: '角色列表' }} request={async () => ({ data: (await enterpriseRoles()).items, success: true })} />
  </PageContainer>;
}
