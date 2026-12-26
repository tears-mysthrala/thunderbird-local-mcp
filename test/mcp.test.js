import test from 'node:test';
import assert from 'node:assert/strict';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {InMemoryTransport} from '@modelcontextprotocol/sdk/inMemory.js';
import {actionSchema,createServer} from '../src/server.js';
import {Actions} from '../src/actions.js';
test('MCP exposes 24 tools; schemas reject injection and there is no approval/send tool',async()=>{
 const call=async method=>method==='status'?{epoch:'00000000-0000-4000-8000-000000000001',sendingEnabled:false}:[];
 const store=new Actions(':memory:','p',call),server=createServer(call,{database:':memory:',profileId:'p'},store);
 const client=new Client({name:'test',version:'1'});const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
 try{const tools=(await client.listTools()).tools;assert.equal(tools.length,24);assert.ok(!tools.some(t=>/approve|send/.test(t.name)));const status=await client.callTool({name:'get_status',arguments:{}});assert.equal(JSON.parse(status.content[0].text).sendingEnabled,false);const draft=await client.callTool({name:'prepare_draft',arguments:{identityId:'id1',to:['a@example.org\r\nBcc:evil@example.org'],subject:'test',body:'test'}});assert.equal(draft.isError,true);const action=await client.callTool({name:'plan_action',arguments:{kind:'move'}});assert.equal(action.isError,true);}
 finally{await client.close();await server.close();store.db.close();}
});

test('action validation retains bounded tags, strict references and required fields',()=>{
 const ref={epoch:'00000000-0000-4000-8000-000000000001',accountId:'a',folderId:'f',messageId:1,fingerprint:'0'.repeat(64)};
 const tags=Array.from({length:20},(_,i)=>String(i));
 const update={kind:'update',ref,properties:{tags}};
 assert.deepEqual(actionSchema.parse(update),update);
 for(const invalid of [
  {...update,properties:{tags:[...tags,'overflow']}},
  {...update,properties:{}},
  {...update,ref:{...ref,unknown:true}},
  {...update,unexpected:true},
  {kind:'move',ref},
  {kind:'delete_folder'},
 ])assert.equal(actionSchema.safeParse(invalid).success,false);
 assert.deepEqual(actionSchema.parse({kind:'move',ref,destination:'target'}),{kind:'move',ref,destination:'target'});
});

test('MCP rejects unknown fields and incomplete plans before contacting the backend',async()=>{
 const calls=[];
 const epoch='00000000-0000-4000-8000-000000000001';
 const server=createServer(async name=>{calls.push(name);return {epoch};},{},{plan:p=>{calls.push(p);return p;}});
 const client=new Client({name:'validation',version:'1'});
 const [a,b]=InMemoryTransport.createLinkedPair();
 await server.connect(a);
 await client.connect(b);
 try{
  const {tools}=await client.listTools();
  for(const {name,inputSchema} of tools){
   if(Object.keys(inputSchema.properties??{}).length)assert.equal(inputSchema.additionalProperties,false,name);
  }
  const folder={kind:'create_folder',parentFolderId:'p',name:'test'};
  const plan=args=>client.callTool({name:'plan_action',arguments:args});
  assert.equal((await plan({...folder,unexpected:true})).isError,true);
  assert.equal((await plan({kind:'move'})).isError,true);
  assert.equal((await client.callTool({name:'list_folders',arguments:{accountId:'a',unexpected:true}})).isError,true);
  assert.deepEqual(calls,[]);
  assert.ok(!(await plan(folder)).isError);
  assert.deepEqual(calls,['status',{...folder,epoch}]);
 }finally{await client.close();await server.close();}
});
