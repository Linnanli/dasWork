import React, {useEffect, useState} from 'react';
import {EditDialog, EditorFeedback} from './EditDialog.jsx';

export function DisableAccountDialog({s,target,dispatch,onClose,onDirtyChange}) {
  const [reason,setReason]=useState(''),[confirmLogin,setConfirmLogin]=useState(''),[version,setVersion]=useState(target.version);
  const current=s.users.find(user=>user.id===target.id);
  const tasks=s.tasks.filter(task=>task.userId===target.id&&['preparing','running','waiting','paused','cancelling','unknown'].includes(task.status));
  const lastAdmin=current?.role==='enterpriseAdmin'&&current.status==='active'&&s.users.filter(user=>user.role==='enterpriseAdmin'&&user.status==='active').length<=1;
  const dirty=!!reason||!!confirmLogin;
  useEffect(()=>{onDirtyChange?.(dirty);return()=>onDirtyChange?.(false);},[dirty,onDirtyChange]);
  return <EditDialog title={`禁用账号 · ${target.name}`} result={s.lastResult} dirty={!!reason||!!confirmLogin} onClose={onClose}>
    <EditorFeedback result={s.lastResult}/>
    <dl><dt>目标账号</dt><dd>{target.login} · {target.name}</dd><dt>读取版本</dt><dd>v{version}</dd><dt>在途 / 未知任务</dt><dd>{tasks.length} 个</dd></dl>
    <div className="note warning"><strong>禁用后立即拒绝新授权</strong><p>既有会话失效；在途仅请求取消，需核对停止证据。历史请求、费用和日志保留，未决费用不会自动释放。</p></div>
    {tasks.map(task=><p key={task.id}>{task.id} · {{cancelling:'取消中',unknown:'停止结果未知',running:'执行中',waiting:'等待确认',paused:'暂停待恢复',preparing:'准备中'}[task.status]}</p>)}
    {lastAdmin&&<p className="error">最后一个可用企业管理员不能禁用。</p>}
    {current?.version!==version&&<div className="note warning"><p>人员版本已变化，输入保留。请重新核对目标状态与影响。</p><button onClick={()=>{setVersion(current?.version);setConfirmLogin('');}}>重新读取当前版本</button></div>}
    <form onSubmit={event=>{event.preventDefault();dispatch({type:'DISABLE_USER',id:target.id,version,reason,confirmLogin});}}>
      <label>禁用原因<input value={reason} maxLength={500} onChange={event=>setReason(event.target.value)}/></label>
      <label>确认账号<input value={confirmLogin} placeholder={`输入 ${target.login}`} autoComplete="off" onChange={event=>setConfirmLogin(event.target.value)}/></label>
      <button className="danger" disabled={lastAdmin||current?.status==='disabled'||!current} type="submit">确认禁用账号</button>
    </form>
  </EditDialog>;
}
