import { Alert, Modal, type ModalProps } from 'antd';
import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { keepModalTabFocus, modalDialog, restoreDialogControl, useModalReturnFocus } from './modalFocus';

export const roleLabels = { ENTERPRISE_ADMIN: '企业管理员', DEPARTMENT_ADMIN: '部门管理员', EMPLOYEE: '普通员工' };
export const statusLabels = { PENDING: '待设置密码', ACTIVE: '已启用', DISABLED: '已禁用' };

export function passwordLength(value: string) {
  return Array.from(value).length;
}

export const passwordRules = [
  { required: true, message: '请输入密码' },
  {
    validator: async (_: unknown, value?: string) => {
      if (value && (passwordLength(value) < 15 || passwordLength(value) > 128)) throw new Error('密码须为 15–128 个字符');
    }
  }
];

export const loginRules = [
  { required: true, message: '请输入登录账号' },
  { pattern: /^[A-Za-z0-9._-]{4,64}$/, message: '账号为 4–64 位字母、数字及 ._-' }
];

export function Feedback({ error, children }: { error?: string; children?: ReactNode }) {
  return error ? <Alert type="error" showIcon title={error} description={children} className="enterprise-feedback" role="alert" /> : null;
}

interface DiscardConfirmation { active: boolean; discard: boolean; modal?: ReturnType<typeof Modal.confirm> }

export function EditModal({ dirty, onCancel, children, ...props }: ModalProps & { dirty?: boolean }) {
  const { scope, restore } = useModalReturnFocus(!!props.open);
  const confirmation = useRef<DiscardConfirmation | undefined>(undefined);
  useEffect(() => {
    const destroyConfirmation = () => {
      const current = confirmation.current;
      confirmation.current = undefined;
      if (current) { current.active = false; current.modal?.destroy(); }
    };
    if (!props.open) destroyConfirmation();
    return destroyConfirmation;
  }, [props.open]);
  const requestClose: ModalProps['onCancel'] = event => {
    if (!dirty) {
      onCancel?.(event);
      return;
    }
    if (confirmation.current) return;
    const dialog = modalDialog(scope);
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    const current: DiscardConfirmation = { active: true, discard: false };
    confirmation.current = current;
    current.modal = Modal.confirm({
      title: '放弃未保存的修改？',
      content: '关闭后将清除本次输入，不会回滚已经提交的业务。结果待确认时请先记录操作编号，以便重新查询。',
      okText: '放弃修改',
      cancelText: '继续编辑',
      focusable: { trap: true, focusTriggerAfterClose: false, autoFocusButton: 'cancel' },
      wrapProps: { onKeyDown: keepModalTabFocus },
      onOk: () => { current.discard = true; },
      afterClose: () => {
        if (confirmation.current === current) confirmation.current = undefined;
        if (!current.active) return;
        // Let the confirmation finish closing before closing its parent, so focus restoration cannot race.
        if (current.discard) onCancel?.(event);
        else restoreDialogControl(active, dialog);
      }
    });
  };
  return <Modal {...props} onCancel={requestClose} destroyOnHidden className="enterprise-edit-modal"
    focusable={{ ...props.focusable, trap: true, focusTriggerAfterClose: false }}
    wrapProps={{ ...props.wrapProps, 'data-enterprise-focus-scope': scope, onKeyDown: (event: KeyboardEvent<HTMLElement>) => { props.wrapProps?.onKeyDown?.(event); keepModalTabFocus(event); } }}
    afterClose={() => { props.afterClose?.(); restore(); }}
  >{children}</Modal>;
}
