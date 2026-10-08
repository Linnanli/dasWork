import React, {useState} from 'react';
import {Building2, ChevronDown, ChevronRight, Folder, Pencil, Plus} from 'lucide-react';

export function DepartmentTree({departments, selected, onSelect, onCreate, onEdit, readOnly, rootLabel}) {
 const [collapsed, setCollapsed] = useState(new Set());
 const toggle = code => setCollapsed(previous => {
  const next = new Set(previous);
  if(next.has(code)) next.delete(code); else next.add(code);
  return next;
 });
 const roots = departments.filter(department => !departments.some(parent => parent.code === department.parentCode));
 function branch(department, level, ancestry = new Set()) {
  if(ancestry.has(department.code)) return null;
  const nextAncestry = new Set(ancestry).add(department.code);
  const children = departments.filter(child => child.parentCode === department.code), expanded = !collapsed.has(department.code);
  return <li key={department.id}>
   <div className={`department-node ${selected === department.code ? 'selected' : ''}`} style={{paddingLeft:12 + level * 18}}>
    {children.length ? <button className="tree-toggle" aria-label={`${expanded ? '收起' : '展开'} ${department.name}`} aria-expanded={expanded} onClick={() => toggle(department.code)}>{expanded ? <ChevronDown size={15}/> : <ChevronRight size={15}/>}</button> : <span className="tree-toggle-spacer"/>}
    <button className="department-select" aria-current={selected === department.code ? 'true' : undefined} onClick={() => onSelect(department.code)}><Folder size={16}/><span>{department.name}<small>{department.code}{department.status === 'inactive' ? ' · 已停用' : ''}</small></span></button>
    {!readOnly && <button className="tree-edit" aria-label={`编辑 ${department.name}`} onClick={() => onEdit(department)}><Pencil size={14}/></button>}
   </div>
   {children.length > 0 && expanded && <ul>{children.map(child => branch(child, level + 1, nextAncestry))}</ul>}
  </li>;
 }
 return <aside className="department-tree panel">
  <div className="section-title"><h2>部门组织</h2>{!readOnly && <button className="plain icon-button" aria-label="新增部门" onClick={onCreate}><Plus size={18}/></button>}</div>
  <ul className="department-branches" aria-label="部门树"><li>
   <div className={`department-node department-root ${selected === 'all' ? 'selected' : ''}`}>
    <button className="tree-toggle" aria-label={`${collapsed.has('all') ? '展开' : '收起'}部门树`} aria-expanded={!collapsed.has('all')} onClick={() => toggle('all')}>{collapsed.has('all') ? <ChevronRight size={15}/> : <ChevronDown size={15}/>}</button>
    <button className="department-select" aria-current={selected === 'all' ? 'true' : undefined} onClick={() => onSelect('all')}><Building2 size={17}/><span>{rootLabel}</span></button>
   </div>
   {!collapsed.has('all') && <ul>{roots.map(department => branch(department, 1))}</ul>}
  </li></ul>
  {!departments.length && <p className="helper">当前授权范围还没有部门。</p>}
 </aside>;
}
