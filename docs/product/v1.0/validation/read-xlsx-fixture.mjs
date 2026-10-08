// Bounded reader for specification XLSX fixtures, not the product upload parser.
import assert from 'node:assert/strict'
import {inflateRawSync} from 'node:zlib'

export function readFixtureWorkbook(bytes) {
  let end = bytes.length-22
  while(end>=Math.max(0,bytes.length-65557)&&bytes.readUInt32LE(end)!==0x06054b50)end--
  assert.ok(end>=0,'XLSX ZIP end record exists')
  const count=bytes.readUInt16LE(end+10),xml={}
  let position=bytes.readUInt32LE(end+16)
  for(let index=0;index<count;index++){
    assert.equal(bytes.readUInt32LE(position),0x02014b50,'valid ZIP directory entry')
    const method=bytes.readUInt16LE(position+10),size=bytes.readUInt32LE(position+20)
    const nameLength=bytes.readUInt16LE(position+28),extraLength=bytes.readUInt16LE(position+30),commentLength=bytes.readUInt16LE(position+32)
    const name=bytes.subarray(position+46,position+46+nameLength).toString('utf8'),offset=bytes.readUInt32LE(position+42)
    const start=offset+30+bytes.readUInt16LE(offset+26)+bytes.readUInt16LE(offset+28)
    const packed=bytes.subarray(start,start+size)
    if(name.endsWith('.xml')){
      assert.ok(method===0||method===8,'supported fixture ZIP compression')
      xml[name]=(method===8?inflateRawSync(packed):packed).toString('utf8')
    }
    position+=46+nameLength+extraLength+commentLength
  }
  const decode=value=>value.replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&')
  const sheet=xml['xl/worksheets/sheet1.xml']
  assert.ok(sheet,'exactly one fixture worksheet')
  assert.ok(!/<(?:\w+:)?f\b/.test(sheet),'import fixtures contain no formulas')
  const rows=[]
  for(const row of sheet.matchAll(/<(?:\w+:)?row\b[^>]*>([\s\S]*?)<\/(?:\w+:)?row>/g)){
    const cells=[]
    for(const cell of row[1].matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g)){
      assert.match(cell[1],/\bt="str"/,'all fixture identifiers are stored as string cells')
      const value=(cell[2]??'').match(/<(?:\w+:)?v>([\s\S]*?)<\/(?:\w+:)?v>/)?.[1]??''
      cells.push(decode(value))
    }
    rows.push(cells)
  }
  const sheetName=decode(xml['xl/workbook.xml'].match(/<(?:\w+:)?sheet\b[^>]*\bname="([^"]+)"/)?.[1]??'')
  return {sheetName,rows}
}
