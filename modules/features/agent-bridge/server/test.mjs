import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from 'ws';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
import {fileURLToPath} from 'node:url';
import {createRelay} from './relay.js';
import {createBridge} from './bridge.js';
import {accessToken,parseToken,validEndpoint,signInvitation,verifyInvitation} from './protocol.js';
const id='abcdefghijklmnopabcdefghijklmnop',secret='a'.repeat(64),token=accessToken(id,secret);
const origin=`chrome-extension://${id}`;
const message=ws=>once(ws,'message').then(([x])=>JSON.parse(x));
async function peer(endpoint,supplied=secret){
  const ws=new WebSocket(endpoint,{origin});await once(ws,'open');
  const response=message(ws);ws.send(JSON.stringify({type:'hello',token:supplied}));return{ws,reply:await response};
}
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn){for(let i=0;i<100;i++){if(await fn())return;await sleep(5);}throw Error('timeout');}
test('token routing and signed invitation validation; secret never sent in URL',async()=>{
  assert.deepEqual(parseToken(token),{extensionId:id,secret});assert.throws(()=>parseToken(secret),/copy the complete Token/);
  const endpoint='ws://127.0.0.1:42424/bridge/11111111-1111-1111-1111-111111111111',expires=Date.now()+60000;
  const proof=await signInvitation(secret,endpoint,expires);
  assert.equal(await verifyInvitation(secret,{endpoint,expires,proof}),true);
  assert.equal(await verifyInvitation('b'.repeat(64),{endpoint,expires,proof}),false);
  assert.equal(await verifyInvitation(secret,{endpoint,expires,proof},expires+1),false);
  assert.equal(await verifyInvitation(secret,{endpoint,expires:expires+1000,proof}),false);
  for(const bad of [endpoint.replace('127.0.0.1','example.com'),endpoint+'?x=1',endpoint.replace('ws:','wss:'),endpoint.replace('127.0.0.1','user@127.0.0.1')])assert.equal(validEndpoint(bad),false);
});
test('relay dynamic ports, authenticated origin and handshake, duplicate and timeout guards',async()=>{
  const relay=await createRelay({timeout:25}),other=await createRelay();let ws;
  try{
    assert.notEqual(relay.status().port,other.status().port);
    await assert.rejects(relay.request('bookmarks_get',{}),/NOT_CONNECTED/);
    const before=new WebSocket(relay.endpoint,{origin});await assert.rejects(once(before,'open'));
    relay.authorize(secret,id);
    const bad=new WebSocket(relay.endpoint,{origin:'https://evil.example'});await assert.rejects(once(bad,'open'));
    const denied=await peer(relay.endpoint,'b'.repeat(64));assert.equal(denied.reply.code,'TOKEN_MISMATCH');denied.ws.close();
    const accepted=await peer(relay.endpoint);ws=accepted.ws;assert.equal(accepted.reply.protocol,2);
    const duplicate=await peer(relay.endpoint);assert.equal(duplicate.reply.code,'ALREADY_CONNECTED');duplicate.ws.close();
    const request=message(ws),pending=relay.request('bookmarks_get',{}),msg=await request;
    ws.send(JSON.stringify({type:'result',id:msg.id,result:{tree:[]}}));assert.deepEqual(await pending,{tree:[]});
    await assert.rejects(relay.request('bookmarks_create',{}),/TIMEOUT_OUTCOME_UNKNOWN/);
    assert.equal(relay.status().connected,false);
  }finally{ws?.close();await relay.close();await other.close();}
});
for(const preconfigured of [false,true])test(`${preconfigured?'environment':'runtime'} Token: Agent initiates pairing, recovery precedes dispatch, dropped channels re-establish without a new credential`,async()=>{
  const sockets=[];let launches=0;
  const bridge=await createBridge({initialToken:preconfigured?token:null,openPage:async href=>{
    launches++;assert.ok(!href.includes(secret)&&!href.includes(token));
    const url=new URL(href);assert.equal(url.host,id);
    const params=new URLSearchParams(url.hash.slice(1));
    const invitation={endpoint:params.get('endpoint'),expires:Number(params.get('expires')),proof:params.get('proof')};
    assert.equal(await verifyInvitation(secret,invitation),true);
    const {ws,reply}=await peer(invitation.endpoint);sockets.push(ws);assert.equal(reply.type,'ready');
    ws.on('message',raw=>{const m=JSON.parse(raw);if(m.type==='request')ws.send(JSON.stringify({type:'result',id:m.id,result:{tree:[{id:'root'}]}}));});
  }});
  try{
    assert.equal(launches,0);assert.equal(bridge.status().connected,false);
    if(!preconfigured){await assert.rejects(bridge.request('bookmarks_get',{}),/AUTH_REQUIRED/);assert.equal((await bridge.pair(token)).connected,true);}
    assert.equal((await bridge.request('bookmarks_get',{})).tree[0].id,'root');assert.equal(launches,1);
    sockets.at(-1).close();await until(()=>!bridge.status().connected);
    assert.ok((await bridge.request('bookmarks_get',{})).tree);assert.equal(launches,2);
    // Switching access off in the extension closes the socket. The bridge keeps
    // the credential, so the next operation re-establishes access on its own:
    // there is no separate re-authorization step.
    const ws=sockets.at(-1);ws.terminate();await until(()=>!bridge.status().connected);
    assert.ok((await bridge.request('bookmarks_get',{})).tree);assert.equal(launches,3);
  }finally{for(const ws of sockets)ws.close();await bridge.close();}
});
test('browser launch failure and pairing timeout return failures, never connected',async()=>{
  for(const openPage of [async()=>{throw Error('BROWSER_LAUNCH_FAILED');},async()=>{}]){
    const bridge=await createBridge({openPage,pairTimeout:20});try{await assert.rejects(bridge.pair(token),/BROWSER_LAUNCH_FAILED|PAIR_TIMEOUT/);assert.equal(bridge.status().connected,false);}finally{await bridge.close();}
  }
});
test('real stdio starts without env, exposes actionable runtime pairing and allocates a port',async()=>{
  const env={...process.env};delete env.BOOKMARK_BRIDGE_TOKEN;
  const transport=new StdioClientTransport({command:process.execPath,args:[fileURLToPath(new URL('./main.js',import.meta.url))],env,stderr:'pipe'});
  const client=new Client({name:'stdio-protocol-test',version:'1'});
  try{
    await client.connect(transport);const tools=await client.listTools();assert.equal(tools.tools.length,8);
    assert.ok(tools.tools.find(x=>x.name==='bridge_pair').description.includes('complete Token'));
    assert.equal((await client.callTool({name:'bookmarks_get',arguments:{}})).isError,true);
    const status=(await client.callTool({name:'bridge_status',arguments:{}})).structuredContent;assert.equal(status.protocol,2);assert.equal(status.connected,false);assert.ok(status.port>0);
    const invalid=await client.callTool({name:'bridge_pair',arguments:{token:secret}});assert.equal(invalid.isError,true);assert.match(invalid.content[0].text,/complete Token/);
  }finally{await client.close();await transport.close();}
});
