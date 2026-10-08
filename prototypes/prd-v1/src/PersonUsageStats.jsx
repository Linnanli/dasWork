import React, {useEffect, useMemo, useRef, useState} from 'react';
import {Chart, BarController, BarElement, LineController, LineElement, PointElement, CategoryScale, LinearScale, Tooltip, Legend, Filler} from 'chart.js';
import {attemptUsage, buildPersonUsage, dayStart, personUsageModels, personUsageSample, usageForRow, usageResults} from './person-usage.mjs';

Chart.register(BarController,BarElement,LineController,LineElement,PointElement,CategoryScale,LinearScale,Tooltip,Legend,Filler);
const number = value => Number(value).toLocaleString('zh-CN');
const money = value => `¥${value.toFixed(2)}`;
const time = value => new Date(value).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai',hour12:false});
const rate = value => value === null ? '—' : `${value.toFixed(1)}%`;
const colors = ['#5876b7','#97a9cf'];

function DataChart({active,type,labels,datasets,label,onSelect,horizontal=false}) {
  const canvas = useRef(null), select = useRef(onSelect);
  select.current = onSelect;
  const content = JSON.stringify({labels,datasets});
  useEffect(() => {
    if(!active) return;
    const chart = new Chart(canvas.current,{
      type,data:JSON.parse(content),
      options:{responsive:true,maintainAspectRatio:false,animation:false,indexAxis:horizontal?'y':'x',
        interaction:{mode:'index',intersect:false},
        onClick:(_,elements)=>{if(elements[0])select.current?.(elements[0].index);},
        plugins:{legend:{display:datasets.length>1,position:'bottom',labels:{boxWidth:10,boxHeight:10,color:'#626b79',font:{size:12}}},tooltip:{enabled:true}},
        scales:{x:{grid:{display:horizontal,color:'#edf0f4'},border:{display:false},ticks:{color:'#737b87',maxTicksLimit:7,font:{size:11},...(horizontal?{precision:0}:{})}},y:{beginAtZero:true,grid:{display:!horizontal,color:'#edf0f4'},border:{display:false},ticks:{color:'#737b87',font:{size:11},precision:0}}},
      },
    });
    return () => chart.destroy();
  },[content,type,active,horizontal]);
  return <div className="usage-chart"><canvas ref={canvas} role="img" aria-label={label}/></div>;
}

function Stat({label,value,detail}) {
  return <div className="person-stat"><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>;
}

export function PersonUsageStats({s,user,active,role}) {
  const [date,setDate]=useState('7days'),[model,setModel]=useState('all'),[result,setResult]=useState('all'),[metric,setMetric]=useState('requests'),[sample,setSample]=useState(false),[page,setPage]=useState(1);
  const day = dayStart(s.now);
  const preview = useMemo(()=>personUsageSample(s,user.id),[user.id,user.departmentCode,day]);
  // Preview affects only this read-only view; permissions always come from the live state.
  const dataState = sample ? {...s,requests:preview.requests,attempts:preview.attempts} : s;
  const data = buildPersonUsage(dataState,user.id,{date,model,result}), stats=data.summary;
  const modelOptions = personUsageModels(dataState,user.id);
  const pages=Math.max(1,Math.ceil(data.rows.length/10)),currentPage=Math.min(page,pages),rows=data.rows.slice((currentPage-1)*10,currentPage*10);
  const change = setter => event => {setter(event.target.value);setPage(1);};
  const trend = metric==='requests' ? data.daily.map(day=>day.requests) : metric==='cost' ? data.daily.map(day=>day.costReports||!day.attempts?day.cost:null) : data.daily.map(day=>day.tokenReports||!day.attempts?day.tokens:null);
  const metricLabel = {requests:'逻辑请求（次）',cost:'已核定费用（CNY）',tokens:'已确认 Token'}[metric];
  if(data.forbidden) return <p className="error" role="alert">人员统计不可访问。</p>;
  return <section className="person-usage" aria-label={`${user.name}的模型使用统计`}>
    <div className="usage-filter-row">
      <div className="usage-person"><strong>{user.name}</strong><span>{user.login} · 仅此人员</span></div>
      <label>日期<select aria-label="统计日期" value={date} onChange={change(setDate)}><option value="today">今天</option><option value="7days">近 7 天</option><option value="30days">近 30 天</option></select></label>
      <label>模型<select aria-label="统计模型" value={model} onChange={change(setModel)}><option value="all">全部已使用模型</option>{modelOptions.map(id=><option key={id} value={id}>{s.models.find(item=>item.id===id)?.name||id}</option>)}</select></label>
      <label>结果<select aria-label="统计结果" value={result} onChange={change(setResult)}><option value="all">全部结果</option>{Object.entries(usageResults).map(([id,label])=><option key={id} value={id}>{label}</option>)}</select></label>
    </div>
    <p className="usage-asof">{time(data.start)} — {time(data.end)} · Asia/Shanghai{sample&&<span className="badge amber">合成统计样本</span>}</p>
    <div className="person-stat-grid">
      <Stat label="逻辑请求" value={number(stats.requests)} detail={`已转发 ${stats.forwarded} · 预检拒绝 ${stats.results.preflightRejected}`}/>
      <Stat label="已确认 Token" value={stats.tokenReports?number(stats.tokens):stats.attempts?'—':'0'} detail={`${stats.tokenReports}/${stats.attempts} 次尝试已上报 · ${stats.unknownUsage} 次未上报`}/>
      <Stat label="已核定费用 · CNY" value={stats.costReports?money(stats.cost):stats.attempts?'—':money(0)} detail={`${stats.unknownCost} 次未核定 · 有效预留 ${money(stats.reserved)}`}/>
      <Stat label="完成成功率" value={rate(stats.successRate)} detail={`${stats.completed}/${stats.terminal} 个已转发终结请求 · 含结果未知`}/>
    </div>
    <div className="usage-facts"><span>Provider 尝试 <strong>{stats.attempts}</strong></span><span>额外重试 <strong>{stats.retries}</strong></span><span>活跃天数 <strong>{stats.activeDays}</strong></span><span>成功请求 P95 <strong>{stats.p95===null?'—':`${(stats.p95/1000).toFixed(2)} 秒`}</strong><small> · {stats.latencySamples} 个有效耗时样本</small></span></div>
    {!stats.requests ? <div className="empty usage-empty"><strong>此人员在当前条件下没有使用记录</strong><p>可调整日期、模型或结果；未上报的用量不会按 0 Token 或免费计算。</p>{(model!=='all'||result!=='all')&&<button onClick={()=>{setModel('all');setResult('all');setPage(1);}}>清空模型与结果筛选</button>}</div> : <>
      <div className="usage-chart-grid">
        <section className="panel"><div className="usage-section-top"><h2>每日使用趋势</h2><div className="usage-metric-switch" aria-label="趋势指标">{[['requests','请求'],['tokens','Token'],['cost','费用']].map(([id,label])=><button key={id} aria-pressed={metric===id} onClick={()=>setMetric(id)}>{label}</button>)}</div></div>
          <DataChart active={active} type="line" labels={data.daily.map(day=>day.date.slice(5))} datasets={[{label:metricLabel,data:trend,borderColor:colors[0],backgroundColor:'#5876b712',fill:true,tension:.25,pointRadius:3,pointHoverRadius:5,borderWidth:2,spanGaps:false}]} label={`${metricLabel}每日趋势，下方提供数据表`}/>
          <details className="chart-data"><summary>查看趋势数据表</summary><div className="table-wrap"><table><thead><tr><th>日期</th><th>请求</th><th>已确认 Token / 未上报次数</th><th>已核定费用 / 未核定次数</th></tr></thead><tbody>{data.daily.map(day=><tr key={day.date}><td>{day.date}</td><td>{day.requests}</td><td>{day.tokenReports?number(day.tokens):day.attempts?'—':'0'} / {day.unknownUsage}</td><td>{day.costReports?money(day.cost):day.attempts?'—':money(0)} / {day.unknownCost}</td></tr>)}</tbody></table></div></details>
        </section>
        <section className="panel"><div className="usage-section-top"><h2>模型使用分布</h2><small>按逻辑请求</small></div>
          <DataChart active={active} type="bar" horizontal labels={data.models.map(model=>model.name)} datasets={[{label:'逻辑请求',data:data.models.map(model=>model.requests),backgroundColor:data.models.map((_,index)=>colors[index%colors.length]),borderRadius:4,maxBarThickness:24}]} label="各模型逻辑请求数量，下方模型明细可筛选" onSelect={index=>{setModel(data.models[index].id);setPage(1);}}/>
          <p className="helper">点击图中的模型筛选；下方明细提供同等入口。</p>
        </section>
      </div>
      <div className="usage-result-list" aria-label="请求结果分布">{Object.entries(usageResults).map(([id,label])=><button key={id} aria-pressed={result===id} onClick={()=>{setResult(result===id?'all':id);setPage(1);}}><span>{label}</span><strong>{stats.results[id]}</strong></button>)}</div>
      <section className="panel"><div className="usage-section-top"><h2>模型明细</h2><small>费用按请求发生时计价版本</small></div><div className="table-wrap"><table><thead><tr><th>模型</th><th>请求 / 尝试</th><th>输入 / 输出 Token</th><th>缓存 / 推理 Token</th><th>已核定费用</th><th>成功率</th></tr></thead><tbody>{data.models.map(model=><tr key={model.id}><td><button className="plain table-link" onClick={()=>{setModel(model.id);setPage(1);}}>{model.name}</button><small className="block">{model.id}</small></td><td>{model.requests} / {model.attempts}</td><td>{model.inputReports?number(model.inputTokens):'—'} / {model.outputReports?number(model.outputTokens):'—'}<small className="block">总用量未上报 {model.unknownUsage} 次</small></td><td>{model.cacheReports?number(model.cacheTokens):'—'} / {model.reasoningReports?number(model.reasoningTokens):'—'}</td><td>{model.costReports?money(model.cost):model.attempts?'—':money(0)}<small className="block">未核定 {model.unknownCost} 次</small></td><td>{rate(model.successRate)}</td></tr>)}</tbody></table></div><p className="helper">缓存是输入的子集，推理是输出的子集，不再加到总 Token。缺字段显示“—”，只累计已上报部分；完整分项覆盖见请求明细。</p></section>
      <section className="panel"><div className="usage-section-top"><h2>请求明细</h2><small>仅元数据 · 不展示提示词与响应正文</small></div><div className="table-wrap"><table><thead><tr><th>时间 / 请求</th><th>模型 / 计价版本</th><th>结果</th><th>尝试</th><th>Token 与费用</th>{role==='enterpriseAdmin'&&<th>追踪</th>}</tr></thead><tbody>{rows.map(row=>{const usage=usageForRow(row);return <tr key={row.id}><td>{time(row.createdAt)}<small className="block">{row.id}</small></td><td>{s.models.find(model=>model.id===row.modelId)?.name||row.modelId}<small className="block">{row.priceVersion||'版本未知'}</small></td><td><span className={`badge ${row.result==='completed'?'green':['failed','preflightRejected'].includes(row.result)?'red':'amber'}`}>{usageResults[row.result]}</span></td><td><details><summary>{row.attempts.length} 次</summary>{row.attempts.map(attempt=><p key={attempt.id}>{attempt.id}<br/>结果 {usageResults[attempt.status] || '结果未知'}<br/>输入 {attemptUsage(attempt).input??'—'} · 输出 {attemptUsage(attempt).output??'—'}<br/>缓存 {attemptUsage(attempt).cache??'—'} · 推理 {attemptUsage(attempt).reasoning??'—'}<br/>费用 {typeof attempt.cost==='number'&&Number.isFinite(attempt.cost)&&attempt.cost>=0?money(attempt.cost):'未核定'}</p>)}</details></td><td>{row.attempts.length?<>{usage.tokens===null?'—':number(usage.tokens)} Token · {usage.cost===null?'费用未核定':money(usage.cost)}{usage.missing>0&&<small className="block">{usage.missing} 次用量未上报</small>}{usage.pending>0&&<small className="block">{usage.pending} 次费用未核定</small>}</>:'未转发'}</td>{role==='enterpriseAdmin'&&<td>{row.taskId?<a href={`#A09/${encodeURIComponent(row.taskId)}`}>查看任务</a>:<span className="muted">未关联</span>}</td>}</tr>;})}</tbody></table></div><div className="pagination"><span>{data.rows.length} 条 · 每页 10 · {currentPage}/{pages}</span><button disabled={currentPage===1} onClick={()=>setPage(currentPage-1)}>上一页</button><button disabled={currentPage===pages} onClick={()=>setPage(currentPage+1)}>下一页</button></div></section>
    </>}
    <details className="demo-controls"><summary>演示控制 · 使用统计样本</summary><p>独立的合成图表样本，不修改人员、请求或账本。</p><button onClick={()=>{setSample(!sample);setModel('all');setResult('all');setPage(1);}}>{sample?'返回当前业务数据':'预览合成统计样本'}</button></details>
  </section>;
}
