import React, {useEffect, useRef, useState} from 'react'
import {PageHeader} from './PageHeader.jsx'
import {selectors} from './enterprise-model.mjs'

const taskLabels = {preparing:'准备中',running:'执行中',waiting:'等待确认',paused:'暂停待恢复',completed:'本轮完成',failed:'执行失败',cancelling:'取消中',cancelled:'已确认停止',unknown:'结果未知'}
const decisionLabels = {ALLOW:'允许',WARN:'带警告允许',DENY:'拒绝',CONFIRM:'单操作确认'}
const resultLabels = {pending:'等待执行结果',notExecuted:'未执行',running:'执行中',success:'成功',failed:'失败',unknown:'结果未知',cancelled:'已停止',waiting:'等待确认'}
const accountLabels = {pendingPassword:'待设置密码',active:'已启用',disabled:'已禁用'}
const tones = {completed:'green',success:'green',active:'green',loaded:'green',passed:'green',approved:'green',waiting:'amber',paused:'amber',cancelling:'amber',unknown:'amber',pending:'amber',failed:'red',invalid:'red',disabled:'red',revoked:'red',DENY:'red','成功':'green','已确认停止':'green','未执行':'amber','等待执行结果':'amber','结果未知':'amber','失败':'red'}
const date = value => value ? new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false}) : '尚无记录'
const money = value => Number.isFinite(value) ? `¥${value.toFixed(2)}` : '未配置'
const Badge = ({value,children}) => <span className={`badge ${tones[value]||''}`}>{children||taskLabels[value]||value}</span>

function downloadText(name,content,type='text/plain;charset=utf-8') {
  const url = URL.createObjectURL(new Blob([content],{type}))
  const link = document.createElement('a')
  link.href=url
  link.download=name
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(()=>URL.revokeObjectURL(url),1000)
}

function Artifact({artifact,historical=false}) {
  const [preview,setPreview]=useState(false)
  const returnFocus=useRef(null)
  useEffect(()=>{setPreview(false)},[artifact?.id])
  if(!artifact)return null
  const close=()=>{setPreview(false);returnFocus.current?.focus()}
  const download=()=>downloadText(artifact.name,artifact.content,'text/markdown;charset=utf-8')
  return <section className="result-card">
    <Badge value="completed">{historical?'已保留结果':'产物已生成'}</Badge><h2>{artifact.name}</h2>{historical&&<p className="helper">第 {artifact.generation||artifact.id.match(/-G(\d+)$/)?.[1]||'此前'} 代次的结果 · 当前限制不删除这份产物</p>}
    <p>9 月合计 200，10 月合计 250，环比增长 25%。报告来自本次合成数据计算。</p>
    <div className="file-row"><div><strong>{artifact.name}</strong><small>Markdown · {date(artifact.createdAt)}</small></div><button ref={returnFocus} onClick={()=>setPreview(true)}>预览报告</button><button onClick={download}>下载报告</button></div>
    <p className="helper">下载由浏览器生成文件，可在下载目录打开。</p>
    {preview&&<div className="modal-backdrop" onMouseDown={event=>{if(event.target===event.currentTarget)close()}}><section role="dialog" aria-modal="true" aria-labelledby="employee-artifact-title" className="modal" onKeyDown={event=>{
      if(event.key==='Escape')close()
      if(event.key==='Tab'){
        const buttons=event.currentTarget.querySelectorAll('button'),first=buttons[0],last=buttons[buttons.length-1]
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus()}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus()}
      }
    }}><div className="section-title"><h2 id="employee-artifact-title">{artifact.name}</h2><button autoFocus onClick={close}>关闭预览</button></div><pre>{artifact.content}</pre><button className="primary" onClick={download}>下载报告</button></section></div>}
  </section>
}

export function EmployeePages({page,s,dispatch,navigate,role,selectedId}) {
  const dispatchRef=useRef(dispatch)
  dispatchRef.current=dispatch
  const [goal,setGoal]=useState('分析 sales.csv 中的月度变化，并生成一份带数据依据的报告。')
  const [workspace,setWorkspace]=useState('演示工作区')
  const [scenario,setScenario]=useState('normal')
  const [followup,setFollowup]=useState('')
  const [enterpriseAddress,setEnterpriseAddress]=useState('https://enterprise.demo.invalid')
  const [login,setLogin]=useState('user01')
  const [loginPassword,setLoginPassword]=useState('')
  const [password,setPassword]=useState('')
  const [confirmation,setConfirmation]=useState('')
  const [recover,setRecover]=useState(false)
  const [recoveryCode,setRecoveryCode]=useState('')
  const [credentialVersion,setCredentialVersion]=useState('1')
  const [inputError,setInputError]=useState('')
  const [notice,setNotice]=useState('')
  const [search,setSearch]=useState('')
  const [capabilityFilter,setCapabilityFilter]=useState('all')
  const [pending,setPending]=useState(null)
  const user=selectors.user(s)
  const effective=selectors.effectiveModels(s)
  const usage=selectors.budgetFor(s)
  const task=selectors.task(s,selectedId||s.selectedTaskId)
  const modelId=s.client.modelId||''
  const canStart=selectors.canStart(s,{goal,modelId,workspace})
  const activeSession=s.client.session==='active'&&user?.status==='active'
  const localTasks=(s.tasks||[]).filter(item=>item.userId===s.client.userId)
  const conflict=localTasks.some(item=>!item.isFixture&&['cancelling','unknown'].includes(item.status))
  const ownTask=task?.userId===s.client.userId?task:null
  const remaining=ownTask?.confirmation?Math.max(0,Math.ceil((ownTask.confirmation.deadline-s.now)/1000)):0
  const send=(type,values={})=>{setInputError('');setNotice('');dispatch({type,...values})}

  useEffect(()=>{setInputError('');setNotice('');setLoginPassword('');setPassword('');setConfirmation('');setRecoveryCode('');setRecover(false)},[page])
  useEffect(()=>{
    if(pending?.kind==='continue'&&selectors.task(s,pending.taskId)?.generation>pending.generation){setFollowup('');setPending(null);return}
    if(!pending||s.lastResult===pending.previousResult)return
    if(s.lastResult?.ok){
      if(pending.kind==='login'&&s.client.session==='active')navigate('E01')
      if(pending.kind==='password'&&s.client.session==='active')navigate('E01')
      if(pending.kind==='task'||pending.kind==='clean'){navigate('E02',s.lastResult.objectId||s.selectedTaskId);setFollowup('')}
      if(pending.kind==='continue')setFollowup('')
    }
    setPending(null)
  },[s.lastResult,s.client.session,s.selectedTaskId,s.tasks,pending,navigate])
  useEffect(()=>{
    if(!ownTask||ownTask.dirty||!activeSession||!['preparing','running'].includes(ownTask.status))return
    const timer=setTimeout(()=>dispatchRef.current({type:'STEP_TASK',id:ownTask.id}),1500)
    return ()=>clearTimeout(timer)
  },[ownTask?.id,ownTask?.status,ownTask?.stage,ownTask?.generation,ownTask?.dirty,activeSession])
  useEffect(()=>{
    if(ownTask?.status==='waiting'&&ownTask.confirmation&&!ownTask.confirmation.consumed&&s.now>=ownTask.confirmation.deadline)dispatch({type:'EXPIRE_CONFIRMATION',id:ownTask.id})
  },[ownTask?.id,ownTask?.status,ownTask?.confirmation?.deadline,ownTask?.confirmation?.consumed,s.now,dispatch])

  const submitPending=(kind,type,values)=>{
    setPending({kind,previousResult:s.lastResult,taskId:ownTask?.id,generation:ownTask?.generation})
    send(type,values)
  }
  const heading=(title,actions)=><PageHeader title={title}>{actions}</PageHeader>
  const errors=<>{inputError&&<p className="error" role="alert">{inputError}</p>}{notice&&<p className="note" role="status">{notice}</p>}</>
  const contact=<p className="helper">请联系企业管理员核对账号、模型和预算，配置恢复后点击刷新。任务不会自动重新执行。</p>
  const gate=<section className="note warning"><strong>{s.client.session==='restricted'?'请先设置新的登录密码':'企业会话尚未可用'}</strong><p>登录和授权恢复后，才能提交新的任务。已有任务历史仍会保留。</p><button onClick={()=>navigate('E00')}>{s.client.session==='restricted'?'前往首次改密':'重新登录'}</button></section>

  if(page==='E00')return <div className="page-pad employee-login">
    <PageHeader title={s.client.session==='restricted'?'设置你的登录密码':recover?'恢复企业账号密码':'登录企业工作台'}/>
    <section className="panel">
      {s.client.session==='restricted'?<form onSubmit={event=>{event.preventDefault();submitPending('password','CLIENT_CHANGE_PASSWORD',{password,confirmation});setPassword('');setConfirmation('')}}>
        <div className="context-card"><div><strong>{user?.name||s.client.userId}</strong><p>{user?.login} · {accountLabels[user?.status]}</p></div><Badge value="waiting">仅可改密</Badge></div>
        <p className="helper">首次改密前没有业务权限。密码 15–128 字符，避免弱密码及原始初始凭据。</p>
        <label>新密码<input type="password" autoComplete="new-password" minLength={15} maxLength={128} required value={password} onChange={event=>setPassword(event.target.value)}/></label>
        <label>再次输入新密码<input type="password" autoComplete="new-password" minLength={15} maxLength={128} required value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label>
        {errors}<button className="primary" disabled={!!pending} type="submit">设置密码并进入工作台</button>
      </form>:recover?<form onSubmit={event=>{event.preventDefault();submitPending('password','CLIENT_RECOVER_PASSWORD',{login:login.trim(),password,confirmation,demoValid:!!recoveryCode.trim(),credentialVersion:Number(credentialVersion)});setPassword('');setConfirmation('');setRecoveryCode('')}}>
        <p className="helper">请管理员在人员详情重新生成并交付受控重置码。30 分钟到期，只可消费一次；重置密码不会启用被禁用的账号。</p>
        <label>账号<input required value={login} onChange={event=>setLogin(event.target.value)}/></label>
        <div className="form-row"><label>合成重置码<input type="password" autoComplete="off" required value={recoveryCode} onChange={event=>setRecoveryCode(event.target.value)} placeholder="任意非空合成码"/></label><label>凭据版本<input type="number" min="1" step="1" required value={credentialVersion} onChange={event=>setCredentialVersion(event.target.value)}/></label></div>
        <label>新密码<input type="password" autoComplete="new-password" minLength={15} maxLength={128} required value={password} onChange={event=>setPassword(event.target.value)}/></label><label>再次输入新密码<input type="password" autoComplete="new-password" minLength={15} maxLength={128} required value={confirmation} onChange={event=>setConfirmation(event.target.value)}/></label>
        {errors}<div className="actions"><button className="primary" type="submit" disabled={!!pending}>重置并建立新会话</button><button type="button" onClick={()=>{setRecover(false);setPassword('');setConfirmation('');setRecoveryCode('')}}>返回登录</button></div>
      </form>:<form onSubmit={event=>{
        event.preventDefault()
        if(!enterpriseAddress.trim()||!login.trim()||!loginPassword.trim())return setInputError('请填写企业地址、账号和合成登录凭据。')
        try{const address=new URL(enterpriseAddress);if(address.protocol!=='https:')throw new Error()}catch{return setInputError('企业地址须为有效的 HTTPS 地址。')}
        submitPending('login','CLIENT_LOGIN',{login:login.trim()});setLoginPassword('')
      }}>
        <label>企业服务地址<input type="url" required value={enterpriseAddress} onChange={event=>setEnterpriseAddress(event.target.value)}/></label>
        <label>账号<input autoComplete="username" required value={login} onChange={event=>setLogin(event.target.value)}/></label>
        <label>登录凭据<input type="password" required autoComplete="off" value={loginPassword} onChange={event=>setLoginPassword(event.target.value)} placeholder="输入任意非空合成凭据"/></label>
        {errors}<div className="actions"><button className="primary" disabled={!!pending} type="submit">登录企业账号</button><button type="button" onClick={()=>{setRecover(true);setLoginPassword('')}}>使用管理员重置码</button>{activeSession&&<button type="button" onClick={()=>navigate('E01')}>返回工作台</button>}</div>
      </form>}
      <p className="helper">此原型仅校验合成输入，不连接企业服务。密码输入不会写入共享状态或下载文件。</p>
      {!user&&<div className="note warning">user01 尚未开通。请在企业管理端建立部门和员工，再交付初始凭据。</div>}
      {s.client.session==='invalid'&&<div className="note warning">当前会话已失效。请管理员恢复账号后重新登录；恢复不会复活旧授权。</div>}
    </section>
  </div>

  if(page==='E01')return <div className="new-task">
    <PageHeader title="新建任务"/>
    {!activeSession&&gate}
    <form onSubmit={event=>{event.preventDefault();if(!goal.trim())return setInputError('请先填写任务目标。');if(goal.length>4000)return setInputError('演示任务目标不能超过 4000 字。');submitPending('task','CREATE_TASK',{goal,modelId,workspace,scenario})}}>
      <label>任务目标<textarea rows={5} value={goal} maxLength={4001} onChange={event=>setGoal(event.target.value)} placeholder="整理资料、处理数据、修改代码，或提出问题…"/></label>
      <div className="form-row"><label>企业模型<select value={modelId} onChange={event=>send('CLIENT_SELECT_MODEL',{id:event.target.value})}><option value="">{effective.ids.length?'请选择获准模型':'当前没有获准模型'}</option>{effective.models.map(item=><option key={item.id} value={item.id}>{item.name} · {item.id}</option>)}</select></label><label>工作区<select value={workspace} onChange={event=>setWorkspace(event.target.value)}><option value="演示工作区">演示工作区 · 读取与写入</option><option value="">不使用文件工作区</option></select></label></div>
      <div className="context-card"><div><strong>本次请求的企业额度</strong><p>剩余 {money(usage.available)} · 本次费用预留上界 ¥15.00</p></div><button type="button" onClick={()=>navigate('E05')}>查看我的用量</button></div>
      <div className="context-card"><div><strong>基础计算与文件输出</strong><p>企业已验证的内置能力；额外能力以新任务创建时的快照为准。</p></div><button type="button" onClick={()=>navigate('E06')}>选择企业能力</button></div>
      <div className="context-card"><div><strong>企业治理策略</strong><p>当前加载 {s.client.policyVersion} · 目标 {s.policies.targetVersion} · {({loaded:'已加载',pending:'待同步',failed:'加载失败'})[s.client.policyStatus]}</p></div><button type="button" onClick={()=>navigate('E07')}>检查策略同步</button></div>
      <p className="helper">{workspace?'目标和合成 CSV 经企业网关发送到获准模型。工作区外读取、未授权出口会被拒绝；覆盖文件需单独确认。':'当前按普通对话执行，仅发送任务目标，不读取文件或生成文件产物。需要处理 sales.csv 时请选择演示工作区。'}</p>
      {errors}{!canStart.ok&&<div className="note warning" role="status"><strong>当前无法开始任务</strong><ul>{canStart.reasons.map(reason=><li key={reason}>{reason}</li>)}</ul>{contact}<button type="button" onClick={()=>send('CLIENT_REFRESH')}>刷新企业配置</button></div>}
      <div className="submit-row"><small>{goal.length} / 4000 字</small><button className="primary" type="submit" disabled={!activeSession||!canStart.ok||!!pending}>开始任务</button></div>
    </form>
    <details className="demo-controls"><summary>演示场景</summary><label>本次执行<select value={scenario} onChange={event=>setScenario(event.target.value)}><option value="normal">读取数据、确认覆盖并生成报告</option><option value="allow">获准目录读取</option><option value="deny">策略拒绝工作区外读取</option><option value="confirm">覆盖现有报告，需单次确认</option><option value="failure">工具执行失败</option><option value="gatewayFailure">网关请求故障</option></select></label></details>
    <div className="example"><strong>公开合成文件 sales.csv</strong><pre>产品,9月,10月{'\n'}A,120,150{'\n'}B,80,100</pre></div>
  </div>

  if(['E02','E03','E04'].includes(page)){
    if(!ownTask)return <div className="empty"><h1>选择一个任务</h1><p>任务创建后可以查看执行、确认和产物。</p><button className="primary" onClick={()=>navigate('E01')}>新建任务</button></div>
    const attempt=s.attempts.find(item=>item.id===ownTask.attemptId)
    const continueBudget=selectors.canStart(s,{goal:followup||'继续任务',modelId:ownTask.modelId,workspace:s.client.workspace})
    const ledgerSettled=attempt?.cost!==null&&attempt?.cost!==undefined
    const canContinue=activeSession&&!conflict&&!ownTask.dirty&&ledgerSettled&&continueBudget.ok&&['paused','completed','failed','cancelled'].includes(ownTask.status)
    const continuedGoal=followup.trim()||'继续完成任务，保留已有结果并核对当前授权。'
    return <>
      <div className="task-heading"><div><small>{ownTask.id} · 第 {ownTask.generation} 代次</small><h1>{ownTask.title||ownTask.goal}</h1></div><Badge value={ownTask.status}/></div>
      <div className="task-body"><section className="conversation">
        <div className="user-message">{ownTask.goal}</div>{(ownTask.followups||[]).map((item,index)=><div className="user-message" key={index}>{typeof item==='string'?item:item.text}</div>)}
        <div className="agent-message"><h2>{ownTask.kind==='chat'?'企业对话':'按已授权范围完成目标'}</h2><p>{ownTask.assistantText||(ownTask.kind==='chat'?'正在使用当前获准模型处理目标。此任务不读取文件、不产生文件写入。':'读取合成数据，计算两期变化，再组织有依据的报告。策略决定与真实执行结果分别记录。')}</p></div>
        <section className="activity"><h3>执行活动</h3>{ownTask.events.length?<ol className="timeline">{ownTask.events.map(event=><li key={event.id}><details><summary><span>{event.action}</span><Badge value={event.result}>{resultLabels[event.result]||event.result}</Badge></summary><p>{event.note}</p><dl><dt>策略决定</dt><dd>{decisionLabels[event.decision]||event.decision}</dd><dt>实际结果</dt><dd>{resultLabels[event.result]||event.result}</dd><dt>操作标识</dt><dd>{event.operationId||'未关联'}</dd><dt>策略 / 代次</dt><dd>{event.policyVersion} / {event.generation}</dd><dt>时间</dt><dd>{date(event.time)}</dd></dl></details></li>)}</ol>:<p className="helper">尚无已收集的执行活动。</p>}</section>
        {ownTask.status==='waiting'&&ownTask.confirmation&&<section className="confirmation" aria-label="单操作确认"><Badge value="waiting">需要你的确认</Badge><h2>覆盖已有报告？</h2><p>演示工作区 / report.md 的现有内容将被本轮报告替换。仅本次操作，不扩大工作区权限。</p><dl><dt>操作</dt><dd>{ownTask.confirmation.operationId}</dd><dt>参数摘要</dt><dd>{ownTask.confirmation.parameterDigest}</dd><dt>剩余有效期</dt><dd><strong aria-live="off">{remaining} 秒</strong></dd></dl><div className="actions"><button className="primary" disabled={!activeSession||remaining===0||ownTask.confirmation.consumed||ownTask.dirty} onClick={()=>send('CONFIRM_OPERATION',{id:ownTask.id,operationId:ownTask.confirmation.operationId})}>确认本次覆盖</button><button disabled={ownTask.confirmation.consumed} onClick={()=>send('REFUSE_OPERATION',{id:ownTask.id})}>拒绝操作</button></div>{remaining===0&&<p className="helper">确认已过期，本次操作未执行；旧确认不能再次使用。</p>}</section>}
        <Artifact artifact={ownTask.artifact}/>
        {(ownTask.artifacts||[]).filter(artifact=>artifact.id!==ownTask.artifact?.id).map(artifact=><Artifact key={artifact.id} artifact={artifact} historical/>)}
        {['paused','failed','cancelling','cancelled','unknown'].includes(ownTask.status)&&<section className="note warning"><strong>{taskLabels[ownTask.status]}</strong><p>{ownTask.pauseReason||ownTask.events.at(-1)?.note||'请核对最新执行状态后继续。'}</p>{['cancelling','unknown'].includes(ownTask.status)&&<p>已有结果保留。尚无完整停止证据，当前工作区的冲突任务与新代次均被阻止。</p>}{ownTask.status==='paused'&&<><p>先核对旧执行，再主动提交新代次；任务累计限额不会清零。</p><button onClick={()=>navigate('E05')}>查看预算和授权</button></>}</section>}
        {ownTask.dirty&&<section className="note warning"><strong>旧上下文保持只读</strong><p>账号或能力已撤销，历史授权不能复活。核清停止并取得新授权后，从干净会话开始。</p><button className="primary" disabled={!activeSession||conflict||!!pending} onClick={()=>submitPending('clean','NEW_CLEAN_TASK',{id:ownTask.id,goal:continuedGoal})}>建立干净会话</button>{(!activeSession||conflict)&&<p className="helper">{conflict?'请先核清在途停止结果。':'请恢复账号并重新登录。'}</p>}</section>}
        {['preparing','running','waiting','paused'].includes(ownTask.status)&&<button className="danger" onClick={()=>send('CANCEL_TASK',{id:ownTask.id})}>取消任务执行</button>}
        {!ownTask.dirty&&<form className="followup" onSubmit={event=>{event.preventDefault();if(!followup.trim())return setInputError('请填写补充目标。');submitPending('continue','CONTINUE_TASK',{id:ownTask.id,text:followup})}}><label>补充目标<textarea rows={2} value={followup} maxLength={4000} onChange={event=>setFollowup(event.target.value)} placeholder="补充要求，或在限制解除后主动继续…"/></label>{errors}<button className="primary" type="submit" disabled={!canContinue||!followup.trim()||!!pending}>发送并开始新代次</button>{!canContinue&&<p className="helper">{conflict?'旧执行尚未核清，不能开始新代次。':!activeSession?'恢复企业会话后重新授权。':['preparing','running','waiting'].includes(ownTask.status)?'当前执行尚未结束，费用预留处理中；请等本轮结束后开始新代次。':!ledgerSettled&&['unknown','cancelled'].includes(ownTask.status)?'费用仍未知，请管理员按账本证据核定；停止证据不等于费用核清。':!continueBudget.ok?continueBudget.reasons.join('；'):'当前执行仍在进行，请等权威终态后开始新代次。'}</p>}</form>}
        <details className="demo-controls"><summary>演示控制 · 执行与停止回执</summary><div className="actions">{['preparing','running'].includes(ownTask.status)&&<button onClick={()=>send('STEP_TASK',{id:ownTask.id})}>推进合成执行</button>}{ownTask.status==='waiting'&&<button onClick={()=>send('ADVANCE_TIME',{milliseconds:Math.max(0,ownTask.confirmation.deadline-s.now)+1000})}>推进至确认过期</button>}{['cancelling','unknown'].includes(ownTask.status)&&<button onClick={()=>send('STOP_PROOF',{id:ownTask.id,evidence:'SIM/STOP/OWNED-EXECUTIONS-VERIFIED'})}>{ownTask.status==='unknown'?'追加迟到停止证据':'提交合成停止证据'}</button>}{ownTask.status==='cancelling'&&<button onClick={()=>send('STOP_TIMEOUT',{id:ownTask.id})}>模拟 30 秒无停止回执</button>}<button onClick={()=>send('RECONNECT')}>重新连接同一执行</button></div><p className="helper">这里的回执仅用于交互验证。重新连接不创建任务、turn 或预算预留。</p></details>
      </section><aside className="task-info"><h3>任务范围</h3><dl><dt>员工 / 部门</dt><dd>{user?.name} / {ownTask.departmentCode}</dd><dt>模型</dt><dd>{ownTask.modelId}</dd><dt>计价版本</dt><dd>{ownTask.priceVersion}</dd><dt>策略版本</dt><dd>{ownTask.policyVersion}</dd><dt>工作区</dt><dd>{(ownTask.workspace??s.client.workspace)||'未选择 · 普通对话'}</dd><dt>能力快照</dt><dd>{ownTask.kind==='chat'?'本轮不使用文件工具':ownTask.versionId?`企业能力 ${ownTask.versionId}`:'基础计算与文件输出'}</dd><dt>thread / turn</dt><dd>{ownTask.thread}<br/>{ownTask.turn}</dd><dt>request / attempt</dt><dd>{ownTask.requestId||'尚未发起'}<br/>{ownTask.attemptId||'尚未发起'}</dd><dt>执行代次</dt><dd>{ownTask.generation}</dd></dl><button onClick={()=>navigate('E05')}>查看本人费用</button><div className="note">管理端核对同一任务、请求和操作的脱敏元数据；本地报告正文不进入管理端追踪。</div></aside></div>
    </>
  }

  if(page==='E05'){
    const attempts=(s.attempts||[]).filter(item=>item.userId===s.client.userId)
    return <>{heading('我的用量与模型状态',<button onClick={()=>send('CLIENT_REFRESH')}>刷新用量与授权</button>)}<div className="page-pad">
      {!activeSession&&gate}<div className="panel"><h2>当前费用占用</h2><div className="status-strip"><span>已结算 <strong>{money(usage.settled)}</strong></span><span>有效预留 <strong>{money(usage.reserved)}</strong></span><span>其中待核对 <strong>{money(usage.pending)}</strong></span><span>剩余 <strong>{money(usage.available)}</strong></span></div><p className="helper">待核对包含在预留内。请求超时、正文到期或重连均不会自动释放未知费用。</p>{usage.rows.length?<div className="table-wrap"><table><thead><tr><th>适用额度层</th><th>上限</th><th>已结算</th><th>预留</th><th>剩余</th></tr></thead><tbody>{usage.rows.map(row=><tr key={row.id}><td>{({enterprise:'企业',department:'部门',user:'个人'})[row.scope]} · {row.objectId}</td><td>{money(row.limit)}</td><td>{money(row.settled)}</td><td>{money(row.reserved)}</td><td>{money(row.limit-row.settled-row.reserved)}</td></tr>)}</tbody></table></div>:<p>尚无有效预算配置。</p>}{contact}</div>
      <section className="panel"><h2>有效模型目录</h2><p className="helper">企业、部门及个人显式范围取交集。失权时不自动切换其他模型。</p>{effective.models.length?<div className="table-wrap"><table><thead><tr><th>模型</th><th>映射版本</th><th>价格版本</th><th>本次选择</th></tr></thead><tbody>{effective.models.map(model=><tr key={model.id}><td>{model.name} · {model.id}</td><td>{model.mappingVersion}</td><td>{model.priceVersion}</td><td>{model.id===modelId?<Badge value="active">已选择</Badge>:<button disabled={!activeSession} onClick={()=>send('CLIENT_SELECT_MODEL',{id:model.id})}>选择模型</button>}</td></tr>)}</tbody></table></div>:<div className="note warning">{effective.reason||'当前没有获准模型，请联系企业管理员。'}</div>}</section>
      <section className="panel"><h2>本人请求与费用记录</h2>{attempts.length?<div className="table-wrap"><table><thead><tr><th>request / attempt</th><th>任务</th><th>结果</th><th>本次预留</th><th>结算</th><th>归属周期</th></tr></thead><tbody>{attempts.map(attempt=><tr key={attempt.id}><td>{attempt.requestId}<br/><small>{attempt.id}</small></td><td><button onClick={()=>{send('SELECT_TASK',{id:attempt.taskId});navigate('E02',attempt.taskId)}}>{attempt.taskId}</button></td><td><Badge value={attempt.status}>{resultLabels[attempt.status]||attempt.status}</Badge></td><td>{money(attempt.reservation)}</td><td>{attempt.cost===null||attempt.cost===undefined?'待核对':money(attempt.cost)}</td><td>{attempt.period}</td></tr>)}</tbody></table></div>:<p className="helper">还没有本人的模型请求记录。无记录不会被当作费用已核清。</p>}</section><p className="helper">最近刷新：{date(s.client.lastRefreshedAt)} · Asia/Shanghai</p><button onClick={()=>navigate('E01')}>返回任务输入</button>
    </div></>
  }

  if(page==='E06'){
    const operations=s.operations||{artifacts:[],enabledVersionId:null}
    const artifacts=operations.artifacts.filter(item=>{
      const available=item.builtin||(item.scan==='passed'&&item.approval==='approved'&&item.listing==='published')
      const matches=item.name.toLowerCase().includes(search.toLowerCase())||item.version.includes(search)
      return matches&&(capabilityFilter==='all'||capabilityFilter==='builtin'&&item.builtin||capabilityFilter==='enabled'&&(item.builtin||item.id===operations.enabledVersionId)||capabilityFilter==='available'&&available||capabilityFilter==='unavailable'&&!available)
    })
    return <>{heading('经过验证的工具与 Skills',<button onClick={()=>send('CLIENT_REFRESH')}>刷新企业能力</button>)}<div className="page-pad"><div className="form-row"><label>搜索名称或版本<input value={search} onChange={event=>setSearch(event.target.value)} placeholder="输入能力名称或版本"/></label><label>可用状态<select value={capabilityFilter} onChange={event=>setCapabilityFilter(event.target.value)}><option value="all">全部能力</option><option value="builtin">内置能力</option><option value="enabled">已启用</option><option value="available">可用</option><option value="unavailable">不可用</option></select></label></div>
      {artifacts.length?artifacts.map(artifact=>{
        const available=artifact.builtin||(artifact.scan==='passed'&&artifact.approval==='approved'&&artifact.listing==='published'),enabled=artifact.builtin||artifact.id===operations.enabledVersionId
        return <section className="cap-card" key={artifact.id}><div><Badge>{artifact.builtin?'内置':artifact.kind} · {artifact.version}</Badge><h2>{artifact.name}</h2><p>{artifact.builtin?'读取获准数据、计算变化并生成报告。':'按数据依据组织结论与建议。'}</p><dl><dt>来源</dt><dd>{artifact.source}</dd><dt>所需范围</dt><dd>{artifact.permissions}</dd><dt>内容摘要</dt><dd>{artifact.digest||'随包预验证'}</dd><dt>检查 / 批准</dt><dd>{artifact.builtin?'随包可信':`${artifact.scan} / ${artifact.approval}`}</dd></dl>{!available&&<p className="error">{artifact.approval==='revoked'?'此精确版本已撤回，新使用和旧上下文恢复均被阻止。':artifact.approval==='invalid'?'内容摘要发生变化，旧批准失效；请等待重新准入。':'必要检查、批准或上架尚未满足，当前不可用。'}{enabled?' 已安装历史保留。':''}</p>}</div><div>{available?<><Badge value="active">{enabled?'已启用':'可用'}</Badge>{!artifact.builtin&&<button className={enabled?'':'primary'} disabled={!activeSession} onClick={()=>send(enabled?'OPS_ARTIFACT_DISABLE':'OPS_ARTIFACT_ENABLE',{versionId:artifact.id,role:role||'employee'})}>{enabled?'停用下一次任务':'启用此版本'}</button>}</>:<Badge value={artifact.approval}>不可用</Badge>}</div></section>
      }):<section className="empty"><h2>没有匹配的能力</h2><p>调整筛选，或返回任务使用企业内置能力。</p><button onClick={()=>{setSearch('');setCapabilityFilter('all')}}>清空筛选</button></section>}
      <button onClick={()=>navigate('E01')}>返回新建任务</button><p className="helper">不能安装未批准的个人来源，也不能回退到已撤回版本。</p>
    </div></>
  }

  if(page==='E07'){
    const instance=s.operations?.instances.find(item=>item.user===s.client.userId)||s.operations?.instances.find(item=>item.id==='DEV-1')
    const runtime=s.operations?.runtimes.find(item=>item.id===instance?.actualVersion)
    const exportDiagnostic=()=>{
      const diagnostic={generatedAt:new Date(s.now).toISOString(),simulation:true,application:'PRD-v1',session:s.client.session,catalogVersion:s.client.catalogVersion,policy:{target:s.policies.targetVersion,loaded:s.client.policyVersion,status:s.client.policyStatus},runtime:{version:instance?.actualVersion||null,target:instance?.targetVersion||null,status:instance?.status||'unknown'},tasks:localTasks.map(item=>({id:item.id,thread:item.thread,turn:item.turn,generation:item.generation,status:item.status,requestId:item.requestId,attemptId:item.attemptId,dirty:item.dirty}))}
      downloadText('dascowork-diagnostic.json',JSON.stringify(diagnostic,null,2),'application/json;charset=utf-8');setNotice('脱敏诊断已交给浏览器下载。')
    }
    return <>{heading('账号与运行环境',<button onClick={()=>send('CLIENT_REFRESH')}>刷新企业状态</button>)}<div className="page-pad">{errors}<div className="panel"><h2>企业账号</h2><dl><dt>账号</dt><dd>{user?.login||s.client.userId}</dd><dt>姓名 / 部门</dt><dd>{user?.name||'尚未开通'} / {user?.departmentCode||'未分配'}</dd><dt>账号状态</dt><dd><Badge value={user?.status}>{accountLabels[user?.status]||'尚未开通'}</Badge></dd><dt>企业会话</dt><dd>{({none:'未登录',restricted:'仅可首次改密',active:'已连接',invalid:'已失效'})[s.client.session]}</dd></dl><div className="actions"><button onClick={()=>navigate('E00')}>{s.client.session==='restricted'?'完成首次改密':'重新登录 / 恢复'}</button><button className="danger" onClick={()=>{send('CLIENT_LOGOUT');navigate('E00')}}>退出当前会话</button></div></div>
      <section className="panel"><h2>网关与治理连接</h2><dl><dt>企业网关</dt><dd>{activeSession?'已连接 · 合成服务':'受限，请先恢复账号会话'}</dd><dt>目录版本</dt><dd>{s.client.catalogVersion||'未获取'}</dd><dt>策略目标</dt><dd>{s.policies.targetVersion}</dd><dt>实际加载</dt><dd>{s.client.policyVersion||'未加载'} · <Badge value={s.client.policyStatus}>{({loaded:'已加载',pending:'待同步',failed:'加载失败'})[s.client.policyStatus]}</Badge></dd><dt>最近采样</dt><dd>{date(s.client.lastRefreshedAt)}</dd></dl>{s.client.policyError&&<p className="error">{s.client.policyError}</p>}<div className="actions"><button disabled={!activeSession} onClick={()=>send('LOAD_POLICY')}>加载当前企业策略</button><button onClick={()=>send('RECONNECT')}>核对并重连当前执行</button></div><p className="helper">保存配置不等于客户端生效。重连只核对当前执行，不创建新代次或重放未知操作。</p></section>
      <section className="panel"><h2>应用与 Runtime</h2><dl><dt>应用构建</dt><dd>{instance?.build||'PRD-v1'}</dd><dt>平台</dt><dd>{instance?.platform||'浏览器交互原型'}</dd><dt>实际 Runtime</dt><dd>{instance?.actualVersion||'尚无实例报告'}</dd><dt>目标 Runtime</dt><dd>{instance?.targetVersion||'未配置'}</dd><dt>准入状态</dt><dd>{runtime?.builtin?'随包可信':runtime?.approval==='approved'?'精确版本已批准':'尚无可信准入结果'}</dd><dt>更新状态</dt><dd>{({success:'实际版本已核对',offline:'实例失联',waiting:'等待安全更新点',sync:'待同步',checking:'下载与校验中',installing:'安装中',unknown:'结果未知'})[instance?.status]||instance?.status||'未报告'}</dd><dt>最近更新检查</dt><dd>{date(s.client.updateCheckedAt)}</dd></dl><button onClick={()=>send('CLIENT_CHECK_UPDATE')}>检查企业更新</button><p className="helper">Runtime 更新失败不会将未知结果显示为成功。活动执行等待安全更新点，不能强停任务完成更新。</p></section>
      <section className="panel"><h2>诊断与恢复</h2><p>导出仅包含任务标识、连接状态和版本，不含目标正文、产物、密码或 Provider 密钥。</p><div className="actions"><button onClick={exportDiagnostic}>导出脱敏诊断</button><button onClick={()=>send('CLIENT_REFRESH')}>重新核对授权和额度</button><button onClick={()=>navigate('E05')}>查看受限原因</button></div>{contact}</section>
    </div></>
  }
  return <div className="empty"><h1>请选择员工页面</h1><button onClick={()=>navigate('E01')}>返回工作台</button></div>
}
