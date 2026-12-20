import { createInterface } from 'node:readline'
import { appendFileSync } from 'node:fs'
import { basename, isAbsolute } from 'node:path'

const composerFixture = process.argv[3] === 'composer'
const composerHtml = `<!doctype html><html><head><meta name="color-scheme" content="light dark"></head><body>
<form><label>Comment <input name="comment"></label>
  <button type="button" id="draft">Add to draft</button>
  <button type="button" id="select">Use selection</button>
  <button type="button" id="send">Send comment</button>
</form><output></output>
<script>
 const send=(method,params,id)=>parent.postMessage({jsonrpc:'2.0',id,method,params},'*')
 const form=document.querySelector('form'), status=document.querySelector('output')
 const message=()=>({role:'user',content:[{type:'text',text:form.elements.comment.value}]})
 document.querySelector('#send').onclick=()=>send('ui/message',message(),4)
 document.querySelector('#draft').onclick=()=>send('ui/message',{...message(),_meta:{'openai/message':{send:false}}},2)
 document.querySelector('#select').onclick=()=>send('ui/update-model-context',{structuredContent:{selection:'selected-node-831'}},3)
 addEventListener('message',({data})=>{
   if(data.id===1&&data.result){send('ui/notifications/initialized',{});status.textContent='Ready'}
   const host=data.result?.hostContext??(data.method==='ui/notifications/host-context-changed'?data.params:null)
   if(host?.theme)document.documentElement.style.colorScheme=host.theme
   if(data.id>=2)status.textContent=data.error?'Declined':({2:'Draft added',3:'Selected',4:'Sent'})[data.id]
 })
 send('ui/initialize',{appInfo:{name:'Comments',version:'1'},appCapabilities:{},protocolVersion:'2026-01-26'},1)
</script></body></html>`
const uri = 'ui://test/editor.html'
const resource = { name: 'Editor', uri, mimeType: 'text/html;profile=mcp-app' }
const fileResource = { ...resource, name: 'File editor', uri: 'ui://test/file.html' }
const fileHtml = `<!doctype html><html><body>
<input aria-label="File content"><button id="save">Save</button><button id="read">Refresh</button>
<output></output><span></span>
<script>
 const send=(method,params,id)=>parent.postMessage({jsonrpc:'2.0',id,method,params},'*')
 const content=document.querySelector('input'), result=document.querySelector('output')
 let uri, etag
 const read=()=>send('resources/read',{uri,_meta:{'openai/resource':{representation:'text'}}},2)
 document.querySelector('#read').onclick=read
 document.querySelector('#save').onclick=()=>send('openai/resources/write',{uri,text:content.value,ifMatch:etag},3)
 addEventListener('message',({data})=>{
   if(data.error){ result.textContent=data.error.message; return }
   if(data.id===1&&data.result) send('ui/notifications/initialized',{})
   if(data.method==='ui/notifications/tool-input'){
     uri=data.params.arguments.file.resourceUri
     send('resources/subscribe',{uri},4)
   }
   if(data.id===4) read()
   if(data.id===2){
     const file=data.result.contents[0], meta=file._meta['openai/resource']
     content.value=file.text
     etag=meta.etag
     result.textContent=meta.writable?'editable':'readonly'
   }
   if(data.method==='notifications/resources/updated'&&data.params.uri===uri)document.querySelector('span').textContent='changed'
   if(data.id===3)result.textContent=data.result.outcome
 })
 send('ui/initialize',{appInfo:{name:'File editor',version:'1'},appCapabilities:{},protocolVersion:'2026-01-26'},1)
</script></body></html>`
const html = `<!doctype html><html><body>
<style>
 body { margin:20px; color:CanvasText; background:Canvas; font:14px system-ui }
 input,button { padding:6px 10px; border:1px solid GrayText; border-radius:6px; font:inherit }
 button { margin-inline:8px }
 output { display:block; margin-top:12px }
</style>
<input aria-label="Draft"/><button>Save draft</button><output></output>
<script>
 const out=document.querySelector('output')
 const send=(method,params,id)=>parent.postMessage({jsonrpc:'2.0',id,method,params},'*')
 let next=2
 document.querySelector('button').onclick=()=>send('tools/call',{name:'save',arguments:{text:document.querySelector('input').value}},next++)
 addEventListener('message',({data})=>{
   if(data.method==='ui/notifications/host-context-changed')document.documentElement.style.colorScheme=data.params.theme
   if(data.id===1&&data.result){
     document.documentElement.style.colorScheme=data.result.hostContext.theme
     send('ui/notifications/initialized',{})
     out.textContent=typeof window.desktopApp+'/'+typeof window.require
   }
   if(data.method==='ui/notifications/tool-result')out.textContent+=' '+data.params.content[0].text
   if(data.id>=2)out.textContent=data.error?.message??data.result.content[0].text
 })
 send('ui/initialize',{appInfo:{name:'Editor',version:'1'},appCapabilities:{},protocolVersion:'2026-01-26'},1)
</script></body></html>`
const ui = { resourceUri: uri }
const appOnly = { ui: { visibility: ['app'] } }
const workbenchTools = [
  {
    name: 'open_board',
    description: 'Open the global board or its editor settings',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: {} },
    _meta: {
      ui: { ...ui, visibility: ['app'] },
      'openai/ui': {
        entrypoints: [
          {
            type: 'global',
            title: 'Demo board',
            quickAction: {
              title: 'Add a note',
              target: { type: 'tool', name: 'add_note', arguments: { title: 'New note' } }
            }
          },
          { type: 'settings', title: 'Board editor' }
        ]
      }
    }
  },
  {
    name: 'add_note',
    description: 'Create a note',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' } },
      required: ['title']
    },
    _meta: { ui: { ...ui, visibility: ['app'] } }
  },
  {
    name: 'read_settings',
    description: 'Read board settings',
    annotations: { readOnlyHint: true },
    inputSchema: { type: 'object', properties: {} },
    _meta: appOnly
  },
  {
    name: 'update_settings',
    description: 'Update board settings',
    inputSchema: { type: 'object', properties: { set: { type: 'object' } }, required: ['set'] },
    _meta: appOnly
  }
]
const settings = {
  schema: {
    type: 'object',
    properties: {
      title: { type: 'string', title: '看板标题', minLength: 1 },
      color: { type: 'string', title: '背景色', enum: ['蓝色', '绿色'] },
      compact: { type: 'boolean', title: '紧凑布局' }
    }
  },
  values: { title: '项目进展', color: '蓝色', compact: false }
}
const requests = new Map()
let sequence = 0
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params, result } = JSON.parse(line)
  if (!method && requests.has(id)) {
    const send = requests.get(id)
    requests.delete(id)
    if (result?.action !== 'accept') return send({ content: [{ type: 'text', text: 'Skipped' }] })
    appendFileSync(process.argv[2], 'save\n')
    return send({ content: [{ type: 'text', text: 'Saved ' + result.content.label }] })
  }
  if (id === undefined) return
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type -- plain JavaScript MCP fixture
  const reply = (result) =>
    process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n')
  switch (method) {
    case 'initialize':
      return reply({
        protocolVersion: params.protocolVersion,
        capabilities: {
          resources: {},
          tools: {},
          extensions: {
            ...(composerFixture ? { 'openai/mentions': { searchTool: 'find_docs' } } : {}),
            'openai/settings': { readTool: 'read_settings', updateTool: 'update_settings' }
          }
        },
        serverInfo: { name: 'demo', version: '1' }
      })
    case 'tools/list':
      return reply({
        tools: [
          ...workbenchTools,
          ...(composerFixture
            ? [
                {
                  name: 'find_docs',
                  description: 'Search example documents',
                  annotations: { readOnlyHint: true },
                  inputSchema: { type: 'object', properties: { query: { type: 'string' } } },
                  _meta: { ...appOnly, connector_name: 'Demo search' }
                }
              ]
            : []),
          {
            name: 'show',
            description: 'Show the test editor',
            annotations: { readOnlyHint: true },
            inputSchema: { type: 'object', properties: {} },
            _meta: {
              ui,
              'openai/ui': {
                entrypoints: [{ type: 'thread', title: 'Demo editor', resourceUri: uri }]
              }
            }
          },
          {
            name: 'open_file',
            description: 'Open the selected test document',
            annotations: { readOnlyHint: true },
            inputSchema: {
              type: 'object',
              properties: { file: { type: 'object' } },
              required: ['file']
            },
            _meta: {
              ui: { resourceUri: fileResource.uri, visibility: ['app'] },
              'openai/ui': {
                entrypoints: [{ type: 'file', extensions: ['dwtest'], title: 'Demo file editor' }]
              }
            }
          },
          {
            name: 'save',
            description: 'Save draft in test fixture',
            inputSchema: {
              type: 'object',
              properties: { text: { type: 'string' } },
              required: ['text']
            },
            _meta: { ui: { visibility: ['app'] } }
          }
        ]
      })
    case 'resources/list':
      return reply({ resources: [resource, fileResource] })
    case 'resources/templates/list':
      return reply({ resourceTemplates: [] })
    case 'resources/read':
      if (params.uri === fileResource.uri)
        return reply({ contents: [{ ...fileResource, text: fileHtml }] })
      return reply({ contents: [{ ...resource, text: composerFixture ? composerHtml : html }] })
    case 'tools/call':
      if (composerFixture && params.name === 'find_docs') {
        return reply({
          content: [],
          structuredContent: {
            items:
              params.arguments.query === 'brand'
                ? [{ type: 'resource_link', name: 'Brand brief', uri: 'https://example.org/brief' }]
                : []
          }
        })
      }
      if (params.name === 'read_settings') {
        return reply({ content: [], structuredContent: settings })
      }
      if (params.name === 'update_settings') {
        Object.assign(settings.values, params.arguments.set)
        appendFileSync(process.argv[2], JSON.stringify(params.arguments.set) + '\n')
        return reply({ content: [], structuredContent: { values: settings.values } })
      }
      if (params.name === 'open_board' || params.name === 'add_note') {
        appendFileSync(process.argv[2], params.name + '\n')
        return reply({ content: [{ type: 'text', text: params.arguments.title ?? 'Board ready' }] })
      }
      if (params.name === 'open_file') {
        const { file } = params.arguments
        const path = params._meta?.['openai/resource']?.path ?? ''
        const valid =
          isAbsolute(path) &&
          basename(path) === file.name &&
          file.resourceUri?.startsWith('codex-resource://') &&
          !file.path
        appendFileSync(process.argv[2], valid ? 'file\n' : 'unexpected arguments\n')
        return reply({ content: [{ type: 'text', text: 'File ready' }] })
      }
      if (params.name === 'save' && params.arguments.text === 'review me') {
        const key = ++sequence
        requests.set(key, reply)
        return process.stdout.write(
          JSON.stringify({
            jsonrpc: '2.0',
            id: key,
            method: 'elicitation/create',
            params: {
              mode: 'form',
              message: 'Review save',
              requestedSchema: {
                type: 'object',
                properties: { label: { type: 'string', title: 'Label' } },
                required: ['label']
              }
            }
          }) + '\n'
        )
      }
      appendFileSync(process.argv[2], params.name + '\n')
      return reply({
        content: [
          {
            type: 'text',
            text: params.name === 'show' ? 'Original result' : 'Saved ' + params.arguments.text
          }
        ]
      })
    default:
      return reply({})
  }
})
