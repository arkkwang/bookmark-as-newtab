import assert from 'node:assert/strict';
import {validToken,generateToken,mcpConfig,accessToken} from '../modules/features/agent-bridge/settings.js';
import { createBookmarkService } from '../modules/features/agent-bridge/bookmarks.js';

export async function runAgentBridgeTests({test,section}) {
  section('Agent Bridge: atomic batch tools');
  await test('token secret is strong; runtime pairing is default and environment credentials are optional',()=>{
    const token=generateToken();assert.match(token,/^[a-f0-9]{64}$/);assert.notEqual(generateToken(),token);
    assert.equal(validToken('short'),false);assert.equal(validToken(' '.repeat(40)),false);
    assert.equal(validToken('manual-token-0123456789abcdef0123456789'),false);
    const config=mcpConfig(token).mcpServers.bookmarks;
    assert.equal(config.command,'npx');
    assert.deepEqual(config.args,['-y','--package','@arkkwang/bookmark-agent-bridge@latest','bookmark-agent-bridge','--stdio']);
    assert.equal(config.env,undefined);
    assert.equal(config.url,undefined);
    assert.equal(mcpConfig(token,{includeToken:false}).mcpServers.bookmarks.env,undefined);
    const portable=accessToken('abcdefghijklmnopabcdefghijklmnop',token);
    assert.equal(mcpConfig(portable,{includeToken:true}).mcpServers.bookmarks.env.BOOKMARK_BRIDGE_TOKEN,portable);
    assert.throws(()=>mcpConfig('short',{includeToken:true}),/INVALID_TOKEN/);
  });
  function fixture(){
    const tree=[{id:'0',children:[{id:'bar',parentId:'0',folderType:'bookmarks-bar',title:'Bar',children:[
      {id:'a',parentId:'bar',index:0,title:'A',url:'https://a.test/'},
      {id:'b',parentId:'bar',index:1,title:'B',url:'https://a.test/'},
      {id:'folder',parentId:'bar',index:2,title:'Folder',children:[{id:'c',parentId:'folder',title:'C',url:'https://c.test/'}]},
    ]}]}];
    const calls=[];
    const api={getTree:async()=>structuredClone(tree),
      update:async(id,changes)=>{calls.push(['update',id]);return{id,...changes};},
      create:async x=>{calls.push(['create',x]);return{id:`created-${calls.length}`,...x};},
      move:async(id,x)=>{calls.push(['move',id,x]);return{id,...x};},
      remove:async id=>{calls.push(['remove',id]);},removeTree:async id=>{calls.push(['removeTree',id]);}};
    return{tree,calls,api,service:createBookmarkService(api)};
  }
  await test('all writes default to dry-run; a one-item batch is a single operation',async()=>{
    const{service,calls}=fixture();
    const r=await service.call('bookmarks_update',{items:[{id:'a',title:'new'}]});
    assert.equal(r.status,'preview');assert.equal(calls.length,0);assert.equal(r.results[0].status,'preview');
    const a=await service.call('bookmarks_update',{items:[{id:'a',title:'new'}],dryRun:false,expectedRevision:r.revision});
    assert.equal(a.status,'applied');assert.deepEqual(calls,[['update','a']]);
  });
  await test('root, managed nodes, URL scripts and invalid parents rejected without writes',async()=>{
    const{service,calls,tree}=fixture();
    for(const[name,items]of[
      ['bookmarks_remove',[{id:'bar',recursive:true}]],
      ['bookmarks_create',[{parentId:'a',title:'x'}]],
      ['bookmarks_update',[{id:'a',url:'javascript:alert(1)'}]],
      ['bookmarks_move',[{id:'folder',parentId:'folder'}]],
      ['bookmarks_remove',[{id:'folder'}]],
    ])await assert.rejects(service.call(name,{items,dryRun:false}));
    tree[0].children[0].children[0].unmodifiable='managed';
    await assert.rejects(service.call('bookmarks_update',{items:[{id:'a',title:'x'}],dryRun:false}),/PROTECTED_NODE/);
    assert.equal(calls.length,0);
  });
  await test('revision detects changes between dry-run and apply',async()=>{
    const{service,tree,calls}=fixture();
    const p=await service.call('bookmarks_remove',{items:[{id:'a'}]});
    tree[0].children[0].children[0].title='external edit';
    await assert.rejects(service.call('bookmarks_remove',{items:[{id:'a'}],dryRun:false,expectedRevision:p.revision}),/STALE_REVISION/);
    assert.equal(calls.length,0);
  });
  await test('batch create can refer to earlier new folder; returns Chrome IDs',async()=>{
    const{service,calls}=fixture();
    const r=await service.call('bookmarks_create',{items:[{parentId:'bar',title:'P',ref:'parent'},{parentId:'$parent',title:'child',url:'https://x.test/'}],dryRun:false});
    assert.equal(r.status,'applied');assert.equal(calls[1][1].parentId,'created-1');
    assert.equal(r.results[1].node.id,'created-2');
  });
  await test('move preserves input order and index; duplicate URLs addressed separately',async()=>{
    const{service,calls}=fixture();
    await service.call('bookmarks_move',{items:[{id:'b',parentId:'bar',index:0},{id:'a',parentId:'folder',index:0}],dryRun:false});
    assert.deepEqual(calls.map(c=>c[1]),['b','a']);assert.equal(calls[0][2].index,0);
  });
  await test('a same-folder index means the resulting position, translated to Chrome move order',async()=>{
    const{service,calls}=fixture();
    const move=async items=>{calls.length=0;await service.call('bookmarks_move',{items,dryRun:false});return calls[0][2];};
    // bar children: a(0), b(1), folder(2); folder children: c(0).
    assert.deepEqual(await move([{id:'a',parentId:'bar',index:1}]),{parentId:'bar',index:2});
    assert.deepEqual(await move([{id:'folder',parentId:'bar',index:0}]),{parentId:'bar',index:0});
    assert.deepEqual(await move([{id:'a',parentId:'bar',index:0}]),{parentId:'bar',index:0});
    assert.deepEqual(await move([{id:'a',parentId:'folder',index:0}]),{parentId:'folder',index:0});
    assert.deepEqual(await move([{id:'c',parentId:'bar',index:2}]),{parentId:'bar',index:2});
    assert.deepEqual(await move([{id:'c',parentId:'bar'}]),{parentId:'bar'});
    await assert.rejects(service.call('bookmarks_move',{items:[{id:'a',parentId:'bar',index:3}],dryRun:false}),/INDEX_OUT_OF_RANGE/);
  });
  await test('batch validates all items before writing',async()=>{
    const{service,calls}=fixture();
    await assert.rejects(service.call('bookmarks_update',{items:[{id:'a',title:'valid'},{id:'missing',title:'invalid'}],dryRun:false}),/NODE_NOT_FOUND/);
    assert.equal(calls.length,0);
  });
  await test('runtime failure stops remaining items, exposing completed/failed/not_executed',async()=>{
    const{service,api}=fixture();let count=0;
    api.update=async id=>{if(++count===2)throw Error('Chrome rejected');return{id};};
    const r=await service.call('bookmarks_update',{items:[{id:'a',title:'x'},{id:'b',title:'y'},{id:'c',title:'z'}],dryRun:false});
    assert.equal(r.status,'partial_failure');assert.deepEqual(r.results.map(x=>x.status),['completed','failed','not_executed']);assert.equal(count,2);
  });
  await test('disconnect before queued work prevents writes; in-flight call cannot be undone',async()=>{
    const{service,api,calls}=fixture();let release,started;
    const pending=new Promise(r=>started=r);
    api.update=async id=>{calls.push(id);started();await new Promise(r=>release=r);return{id};};
    const p=service.call('bookmarks_update',{items:[{id:'a',title:'x'},{id:'b',title:'y'}],dryRun:false});
    await pending; service.dispose();release();
    const result=await p; assert.equal(result.status,'partial_failure');assert.deepEqual(calls,['a']);
    await assert.rejects(service.call('bookmarks_get',{}),/DISCONNECTED/);
  });
  await test('get tree or exact nodes; search batched queries returns bounded results',async()=>{
    const{service}=fixture();
    assert.equal((await service.call('bookmarks_get',{})).tree[0].children[0].id,'bar');
    const r=await service.call('bookmarks_get',{ids:['a','missing','folder'],subtree:false});
    assert.deepEqual(r.results.map(x=>x.status),['found','not_found','found']);assert.equal(r.results[2].node.children,undefined);
    const s=await service.call('bookmarks_search',{queries:['a.test','none'],limit:1});
    assert.equal(s.results[0].total,2);assert.equal(s.results[0].matches.length,1);assert.equal(s.results[1].total,0);
  });
  await test('unknown tools, oversize batches and unknown properties are rejected',async()=>{
    const{service}=fixture();
    await assert.rejects(service.call('eval',{code:'evil'}),/UNKNOWN_TOOL/);
    for(const items of [[],Array(101).fill({id:'a'}),[{id:'a',unexpected:true}]])await assert.rejects(service.call('bookmarks_remove',{items,dryRun:false}));
  });
}
