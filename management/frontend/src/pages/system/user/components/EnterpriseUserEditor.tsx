import { Alert, Form, message } from 'antd';
import { useEffect, useState } from 'react';
import type { UserForm } from '@/api/system/user/types';
import type { DeptTreeVO } from '@/api/system/dept/types';
import type { PostVO } from '@/api/system/post/types';
import { departmentTree, savePerson, userInfo } from '@/api/enterprise/templateAdapter';
import { personImpact, postOptions, type DeliveryReference, type OrganizationWrite, type Person } from '@/api/enterprise';
import { errorText } from '@/api/enterprise/request';
import { useEnterpriseStore } from '@/stores/enterpriseStore';
import { useCommand } from '@/pages/admin/useCommand';
import GatewayWriteStatus from '@/pages/admin/GatewayWriteStatus';
import UserFormModal from './UserFormModal';

interface SelectNode { title: string; value: string | number; disabled?: boolean; children?: SelectNode[] }
const treeNodes = (rows: DeptTreeVO[]): SelectNode[] => rows.map(row => ({ title: row.label, value: row.id, disabled: row.disabled, children: row.children ? treeNodes(row.children) : undefined }));
export default function EnterpriseUserEditor({ open, id, departmentId, onClose, onSuccess }: {
  open: boolean; id?: string | number; departmentId?: string | number; onClose: () => void; onSuccess: (result: Person | (Person & DeliveryReference)) => void | Promise<void>;
}) {
  const [form] = Form.useForm<UserForm>();
  const [tree, setTree] = useState<DeptTreeVO[]>([]);
  const [posts, setPosts] = useState<PostVO[]>([]);
  const [originalDepartment, setOriginalDepartment] = useState<string>();
  const [loaded, setLoaded] = useState(false);
  const [loadingError, setLoadingError] = useState<string>();
  const [receipt, setReceipt] = useState<Person & OrganizationWrite>();
  const [restored, setRestored] = useState(false);
  const finish = async (value: Person) => { message.success('操作成功'); await onSuccess(value); onClose(); };
  const command = useCommand<Person & OrganizationWrite>(async value => {
    if (value.operationId) { setReceipt(value); setRestored(false); }
    else await finish(value);
  });
  const load = async (keepDraft = false) => {
    try {
      const [details, departments] = await Promise.all([userInfo(id), departmentTree()]);
      setTree(departments.data); setPosts(!id && departmentId ? (await postOptions(departmentId)).items : details.data.posts);
      setOriginalDepartment(details.data.user?.deptId ? String(details.data.user.deptId) : undefined);
      if (keepDraft) {
        form.setFieldValue('version', details.data.user?.version); command.setConflict(false);
        command.setError('已读取当前版本，保留本次输入，请核对资料和岗位后再次提交。');
      } else {
        form.resetFields(); form.setFieldsValue({ ...details.data.user, deptId: details.data.user?.deptId || departmentId,
          postIds: details.data.postIds, gender: details.data.user?.gender || '2', reason: '' });
      }
      setLoaded(true); setLoadingError(undefined);
    } catch (failure) { setLoadingError(errorText(failure)); }
  };
  useEffect(() => {
    if (!open) return;
    setLoaded(false); setReceipt(undefined); setRestored(false); command.reset(); void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, id]);
  const submit = async (values: UserForm) => {
    if (!loaded || command.busy || command.pending || command.conflict || (receipt && !restored)) return false;
    const data = { ...values, userId: id, version: form.getFieldValue('version') };
    if (id && String(data.deptId || '') !== String(originalDepartment || '')) {
      try {
        await personImpact(String(id), String(data.deptId || '0'));
        // The form already previews that history and independent scopes remain unchanged.
      } catch (failure) { command.setError(errorText(failure)); return false; }
    }
    setReceipt(undefined);
    await command.execute(commandId => savePerson(data, commandId));
    return false; // only the success callback closes the modal; errors preserve the draft.
  };
  const deptId = Form.useWatch('deptId', form);
  return <UserFormModal enterprise open={open} title={id ? '修改用户' : '新增用户'} form={form} initialValues={{ gender: '2', postIds: [] }}
    currentUserId={useEnterpriseStore.getState().identity?.id} deptTreeData={treeNodes(tree)} postOptions={posts} roleOptions={[]}
    genderOptions={[{ value: '0', label: '男' }, { value: '1', label: '女' }, { value: '2', label: '未知' }]} statusOptions={[]}
    feedback={<>{loadingError && <Alert type="error" title={loadingError} />}{command.feedback}
      {receipt?.operationId && <GatewayWriteStatus key={receipt.operationId} id={receipt.operationId} onTerminal={operation => {
        if (operation.state === 'SUCCEEDED') void finish(receipt);
        if (operation.state === 'FAILED' && !restored) { setRestored(true); command.setConflict(true); }
      }} />}
      {id && String(deptId || '') !== String(originalDepartment || '') && <Alert type="info" title="调岗会同步有效会话的权限。请重新选择目标部门岗位。" />}</>}
    busy={command.busy || !loaded} pending={!!command.pending || (!!receipt && !restored)} conflict={command.conflict} onReread={() => void load(true)}
    onDeptChange={async value => { try { setPosts((await postOptions(value)).items); } catch (failure) { command.setError(errorText(failure)); } }}
    onClose={onClose} onFinish={submit} />;
}
