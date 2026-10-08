const columns={people:['login','name','departmentCode','jobNumber','email'],departments:['code','name','parentCode']};
const utf8=new TextDecoder();
const nodes=(root,name)=>Array.from(root.getElementsByTagNameNS('*',name));
function xml(text){const doc=new DOMParser().parseFromString(text,'application/xml');if(nodes(doc,'parsererror').length)throw new Error('工作簿 XML 损坏，请重新下载模板。');return doc;}
async function unzip(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
 for(let p=bytes.length-22;p>=Math.max(0,bytes.length-65557);p--)if(view.getUint32(p,true)===0x06054b50){end=p;break;}
 if(end<0)throw new Error('文件不是有效的 XLSX 工作簿。');
 const files=new Map();let p=view.getUint32(end+16,true),count=view.getUint16(end+10,true),total=0;
 for(let i=0;i<count;i++){
  if(p+46>bytes.length||view.getUint32(p,true)!==0x02014b50)throw new Error('工作簿目录损坏。');
  const method=view.getUint16(p+10,true),compressed=view.getUint32(p+20,true),size=view.getUint32(p+24,true),nameLen=view.getUint16(p+28,true),extra=view.getUint16(p+30,true),comment=view.getUint16(p+32,true),offset=view.getUint32(p+42,true);
  const name=utf8.decode(bytes.subarray(p+46,p+46+nameLen));p+=46+nameLen+extra+comment;
  if(!name.endsWith('.xml')&&!name.endsWith('.rels'))continue;
  total+=size;if(total>8*1024*1024)throw new Error('工作簿解压内容超过演示容量 8 MiB，请缩小文件。');
  if(offset+30>bytes.length||view.getUint32(offset,true)!==0x04034b50)throw new Error('工作簿条目损坏。');
  const start=offset+30+view.getUint16(offset+26,true)+view.getUint16(offset+28,true),data=bytes.slice(start,start+compressed);
  if(data.length!==compressed)throw new Error('工作簿条目不完整。');
  let out;if(method===0)out=data;else if(method===8){
   if(typeof DecompressionStream==='undefined')throw new Error('当前浏览器无法解压 XLSX，请使用支持解压的浏览器。');
   const stream=new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
   out=new Uint8Array(await new Response(stream).arrayBuffer());
  }else throw new Error('此工作簿压缩格式不受演示解析器支持，请使用提供的模板。');
  if(out.length!==size)throw new Error('工作簿条目长度不一致。');files.set(name,utf8.decode(out));
 }
 return files;
}
export async function parseWorkbook(file,kind='people'){
 if(!columns[kind])throw new Error('未知导入种类。');
 if(!file.name?.toLowerCase().endsWith('.xlsx'))throw new Error('仅接受 XLSX 模板；CSV 不是产品上传格式。');
 if(file.size>1024*1024)throw new Error('文件超过原型演示上限 1 MiB，未写入任何数据。');
 const files=await unzip(new Uint8Array(await file.arrayBuffer())),workbook=files.get('xl/workbook.xml'),rels=files.get('xl/_rels/workbook.xml.rels');
 if(!workbook||!rels)throw new Error('缺少工作簿清单。');
 const sheet=nodes(xml(workbook),'sheet').find(s=>s.getAttribute('name')===kind);
 if(!sheet)throw new Error(`缺少 ${kind} 工作表，请使用对应模板。`);
 const rid=sheet.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
 const target=nodes(xml(rels),'Relationship').find(r=>r.getAttribute('Id')===rid)?.getAttribute('Target');
 const path=target?.startsWith('/')?target.slice(1):'xl/'+target;
 if(!target||!files.has(path))throw new Error('无法读取模板工作表。');
 const shared=files.has('xl/sharedStrings.xml')?nodes(xml(files.get('xl/sharedStrings.xml')),'si').map(si=>nodes(si,'t').map(t=>t.textContent).join('')):[];
 const rows=nodes(xml(files.get(path)),'row').map(row=>{
  const result=[];for(const cell of nodes(row,'c')){
   const letters=(cell.getAttribute('r')||'A1').match(/^[A-Z]+/)[0];let col=0;for(const letter of letters)col=col*26+letter.charCodeAt(0)-64;
   const type=cell.getAttribute('t'),raw=nodes(cell,'v')[0]?.textContent||'';
   result[col-1]=type==='s'?shared[Number(raw)]??'':type==='inlineStr'?nodes(cell,'t').map(t=>t.textContent).join(''):raw;
  }return result;
 });
 const header=rows.shift()||[],expected=columns[kind];
 if(header.length!==expected.length||expected.some((x,i)=>header[i]!==x))throw new Error(`字段不匹配。第 1 行必须为 ${expected.join(' / ')}。`);
 const populated=rows.filter(row=>row.some(Boolean));if(populated.length>1000)throw new Error('超过原型演示上限 1000 行，未静默截断。');
 return populated.map(row=>Object.fromEntries(expected.map((name,i)=>[name,row[i]??''])));
}
export function downloadTemplate(kind='people'){
 const a=document.createElement('a');a.href=`/fixtures/${kind}-template.xlsx`;a.download=`${kind}-template.xlsx`;a.click();
}
