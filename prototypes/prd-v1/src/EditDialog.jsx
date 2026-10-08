import React, {createContext, useContext, useEffect, useId, useRef, useState} from 'react';
import {X} from 'lucide-react';

const CloseEditor = createContext(null);
const InitialResult = createContext(undefined);

export function ResultScope({result, children}) {
 const initial = useRef(result);
 return <InitialResult.Provider value={initial.current}>{children}</InitialResult.Provider>;
}

export function useEditorResult(result) {
 const initial = useContext(InitialResult);
 return initial === result ? null : result;
}

export function EditorFeedback({result}) {
 const current = useEditorResult(result);
 if(!current?.message) return null;
 return <div className={current.ok ? 'note' : 'error'} role={current.ok ? 'status' : 'alert'}>
  {current.message}
  {current.objectId && <small className="block">对象 / 操作：{current.objectId}</small>}
 </div>;
}

export function DialogCancel({children = '取消'}) {
 const close = useContext(CloseEditor);
 return <button type="button" onClick={close}>{children}</button>;
}

export function EditDialog({title, onClose, dirty, result, children, wide = false}) {
 const dialog = useRef(null), initialResult = useRef(result), lastResult = useRef(result), submitting = useRef(false), titleId = useId();
 const [changed, setChanged] = useState(false), [discarding, setDiscarding] = useState(false);
 const requestClose = () => (dirty ?? changed) ? setDiscarding(true) : onClose();
 const keepFocus = event => {
  if(event.key !== 'Tab') return;
  const controls = [...dialog.current.querySelectorAll('button,input,select,textarea,a[href],[tabindex]')]
   .filter(element => !element.disabled && element.tabIndex >= 0 && element.getClientRects().length);
  if(!controls.length) return;
  const index = controls.indexOf(document.activeElement);
  const next = (index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length;
  event.preventDefault();controls[next].focus();
 };
 useEffect(() => {
  const element = dialog.current, previous = document.activeElement;
  element.showModal();
  element.querySelector('input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')?.focus();
  const previousOverflow = document.body.style.overflow;
  document.body.style.overflow = 'hidden';
  return () => {
   element.close();document.body.style.overflow = previousOverflow;
   if(previous?.isConnected && !previous.disabled) {previous.focus();return;}
   const rowControl = previous?.closest('tr')?.querySelector('button:not(:disabled),a[href]');
   const fallback = rowControl?.isConnected ? rowControl : document.querySelector('main input:not(:disabled),main button:not(:disabled)');
   fallback?.focus();
  };
 }, []);
 useEffect(() => {
  if(!discarding) dialog.current?.querySelector('input:not(:disabled),select:not(:disabled),textarea:not(:disabled)')?.focus();
 }, [discarding]);
 useEffect(() => {
  if(result === lastResult.current) return;
  lastResult.current = result;
  if(submitting.current && result?.ok) onClose();
  if(result && !result.ok) {
   const error = dialog.current.querySelector('[role="alert"]');
   if(error) {error.tabIndex = -1;error.focus();}
  }
  submitting.current = false;
 }, [result, onClose]);
 return <dialog ref={dialog} className={`edit-dialog ${wide ? 'edit-dialog-wide' : ''}`} aria-labelledby={titleId}
  onKeyDown={keepFocus}
  onCancel={event => {event.preventDefault();requestClose();}}
  onClick={event => {if(event.target === dialog.current) requestClose();}}>
  <div className="edit-dialog-header"><h2 id={titleId}>{title}</h2><button className="plain icon-button" aria-label="关闭弹窗" onClick={requestClose}><X size={19}/></button></div>
  {discarding && <div className="edit-discard" role="alert"><strong>放弃尚未保存的修改？</strong><p>已保存的数据保留，本次输入将清除。</p><div className="actions"><button className="primary" autoFocus onClick={() => setDiscarding(false)}>继续编辑</button><button className="danger" onClick={onClose}>放弃并关闭</button></div></div>}
  <InitialResult.Provider value={initialResult.current}><CloseEditor.Provider value={requestClose}><div className="edit-dialog-body" hidden={discarding}
   onChangeCapture={() => {setChanged(true);submitting.current = false;}}
   onSubmitCapture={() => {submitting.current = true;}}
   onClickCapture={event => {const button = event.target.closest('button');if(button && /^(保存|确认保存|创建|提交|登记|发布并|批准|确认撤回|撤回 Runtime|确认禁用|重新启用)/.test(button.textContent.trim())) submitting.current = true;}}>{children}</div><div className="edit-dialog-footer" hidden={discarding}><DialogCancel/></div></CloseEditor.Provider></InitialResult.Provider>
 </dialog>;
}

export function EditSurface({title, trigger = '编辑', summary, onReset, onOpen, dirty, result, children, wide = false, enabled = true, openKey}) {
 const [open, setOpen] = useState(false);
 useEffect(() => {if(openKey && enabled) setOpen(true);},[openKey,enabled]);
 const close = () => {onReset?.();setOpen(false);};
 return <>
  <div className="edit-surface"><div>{summary || <p className="helper">查看当前配置，点击编辑进行修改。</p>}</div>{enabled && <button onClick={() => onOpen ? onOpen() : setOpen(true)}>{trigger}</button>}</div>
  {open && <EditDialog title={title} onClose={close} dirty={dirty} result={result} wide={wide}>{children}</EditDialog>}
 </>;
}
