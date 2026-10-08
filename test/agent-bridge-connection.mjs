import test from 'node:test';
import assert from 'node:assert/strict';
import {connectBridge} from '../modules/features/agent-bridge/connection.js';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function fixture(options={}){
  let ws,disconnects=0;const states=[],calls=[];
  class Socket{
    readyState=0;sent=[];
    constructor(){ws=this;}
    send(value){this.sent.push(JSON.parse(value));}
    close(){this.readyState=3;this.onclose?.();}
    open(){this.readyState=1;return this.onopen();}
    message(value){return this.onmessage({data:JSON.stringify(value)});}
  }
  const api={getTree:async()=>{calls.push('getTree');return[{id:'0',children:[{id:'1',parentId:'0',children:[]}]}];},create:async data=>{calls.push('create');return{id:'2',...data};}};
  const stop=connectBridge({url:'ws://127.0.0.1:33333/bridge/11111111-1111-1111-1111-111111111111',token:'test-token',api,WebSocketClass:Socket,onStatus:s=>states.push(s),onDisconnect:()=>disconnects++,heartbeatMs:10,handshakeMs:100,...options});
  return{get ws(){return ws;},states,calls,stop,get disconnects(){return disconnects;}};
}
test('background heartbeat and disposal; no user-controlled connection needed',async()=>{
  const f=fixture();try{
    await f.ws.open();await f.ws.message({type:'ready',protocol:2});
    assert.equal(f.ws.sent[0].type,'hello');await sleep(25);
    assert.ok(f.ws.sent.some(m=>m.type==='keepalive'));
    f.stop();const sent=f.ws.sent.length;await sleep(25);
    assert.equal(f.ws.sent.length,sent);assert.equal(f.disconnects,0);
  }finally{f.stop();}
});
test('persisted permission is checked on every operation; rejected requests cannot read or write',async()=>{
  let allowed=true;const f=fixture({authorize:async()=>allowed});
  try{
    await f.ws.open();await f.ws.message({type:'ready',protocol:2});
    await f.ws.message({type:'request',id:'read',tool:'bookmarks_get',args:{}});
    assert.deepEqual(f.calls,['getTree']);allowed=false;
    await f.ws.message({type:'request',id:'denied-read',tool:'bookmarks_get',args:{}});
    await f.ws.message({type:'request',id:'denied-write',tool:'bookmarks_create',args:{items:[{parentId:'1',title:'no'}],dryRun:false}});
    assert.deepEqual(f.calls,['getTree']);
    assert.deepEqual(f.ws.sent.filter(m=>m.error).map(m=>m.error),['ACCESS_DISABLED','ACCESS_DISABLED']);
  }finally{f.stop();}
});
test('revocation during an asynchronous authorization check prevents native API calls',async()=>{
  let release,checks=0;const f=fixture({authorize:()=>++checks===1?Promise.resolve(true):new Promise(resolve=>{release=resolve;})});
  try{
    await f.ws.open();await f.ws.message({type:'ready',protocol:2});
    const pending=f.ws.message({type:'request',id:'read',tool:'bookmarks_get',args:{}});
    await sleep(0);f.stop();release(true);await pending;
    assert.deepEqual(f.calls,[]);assert.equal(f.ws.sent.filter(m=>m.type==='result').length,0);
  }finally{f.stop();}
});
test('configuration errors remain visible; close event cannot replace them; one retry signal',async()=>{
  const f=fixture();try{
    await f.ws.open();await f.ws.message({type:'error',code:'TOKEN_MISMATCH'});
    assert.match(f.states.at(-1).text,/Token 不匹配/);assert.equal(f.disconnects,1);
    f.ws.onerror();assert.equal(f.disconnects,1);
  }finally{f.stop();}
});
test('handshake timeout closes socket and requests recovery',async()=>{
  const f=fixture({handshakeMs:10});try{
    await sleep(25);assert.equal(f.ws.readyState,3);assert.equal(f.disconnects,1);
  }finally{f.stop();}
});
test('unauthenticated requests are ignored and duplicate writes never replay',async()=>{
  const f=fixture();try{
    await f.ws.open();const request={type:'request',id:'write',tool:'bookmarks_create',args:{items:[{parentId:'1',title:'once'}],dryRun:false}};
    await f.ws.message(request);assert.deepEqual(f.calls,[]);
    await f.ws.message({type:'ready',protocol:2});await f.ws.message(request);await f.ws.message(request);
    assert.equal(f.calls.filter(x=>x==='create').length,1);assert.equal(f.disconnects,1);
  }finally{f.stop();}
});
