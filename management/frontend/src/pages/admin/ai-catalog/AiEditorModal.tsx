import { Alert, Button, Modal, Space, type ModalProps } from 'antd';
import { useState, type ReactNode } from 'react';
import { keepModalTabFocus } from '../modalFocus';

/** An inline discard step keeps a single dialog and preserves inputs until discard is confirmed. */
export default function AiEditorModal({
  closeLabel,
  dirty,
  pending,
  onClose,
  children,
  ...props
}: ModalProps & {
  closeLabel?: string;
  dirty?: boolean;
  pending?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const [discard, setDiscard] = useState(false);
  const requestClose = () => {
    if (props.confirmLoading) return;
    if (dirty || pending) setDiscard(true);
    else onClose();
  };
  return (
    <Modal
      {...props}
      open={props.open ?? true}
      destroyOnHidden={props.destroyOnHidden ?? true}
      closable={props.closable ?? !closeLabel}
      focusable={{ trap: true }}
      wrapProps={{ onKeyDown: keepModalTabFocus }}
      onCancel={requestClose}
      footer={
        discard ? (
          <Space>
            <Button onClick={() => setDiscard(false)}>继续编辑</Button>
            <Button danger onClick={onClose}>
              放弃并清除输入
            </Button>
          </Space>
        ) : closeLabel ? (
          <Space wrap>
            <Button autoInsertSpace={false} disabled={props.confirmLoading} onClick={requestClose}>
              {closeLabel}
            </Button>
            {props.footer as ReactNode}
          </Space>
        ) : (
          props.footer
        )
      }
    >
      {discard && (
        <Alert
          type="warning"
          title="放弃本次输入"
          description={
            pending ? `结果待确认。请记录操作编号 ${pending}，关闭后通过顶部查询操作找回。` : '关闭后清除未保存的输入。'
          }
        />
      )}
      <div hidden={discard}>{children}</div>
    </Modal>
  );
}
