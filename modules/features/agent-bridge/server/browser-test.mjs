// Real product manifest + real stdio + real browser launcher. No source/port
// substitutions or test worker. All browser writes stay in a temporary profile.
import assert from 'node:assert/strict';
import {mkdtemp,cp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StdioClientTransport} from '@modelcontextprotocol/sdk/client/stdio.js';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright-core');
const root=fileURLToPath(new URL('../../../../',import.meta.url)),temp=await mkdtemp(join(tmpdir(),'bookmark-agent-initiated-'));
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,ms=15000){let last;const end=Date.now()+ms;do{try{last=await fn();if(last)return last;}catch(e){last=e;}await sleep(100);}while(Date.now()<end);throw Error(`Timed out: ${last}`);}
let context,client,transport;const stderr=[],browserErrors=[];let invitationCount=0;
try{
  const extension=join(temp,'extension'),profile=join(temp,'profile');
  await cp(root,extension,{recursive:true,filter:p=>!p.split(/[\\/]/).some(x=>['node_modules','.git','.playwright-mcp','.playwright-cli'].includes(x))});
  const sourceManifest=await readFile(join(root,'manifest.json'),'utf8');
  assert.equal(await readFile(join(extension,'manifest.json'),'utf8'),sourceManifest);
  const launch=async()=>{
    const c=await chromium.launchPersistentContext(profile,{headless:process.env.BOOKMARK_TEST_HEADLESS==='1',executablePath:process.env.BROWSER_EXECUTABLE,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
    c.on('page',p=>{
      p.on('console',msg=>{if(msg.type()==='error')browserErrors.push(msg.text());});p.on('pageerror',e=>browserErrors.push(e.message));
      let counted=false;const count=()=>{if(!counted&&p.url().includes('/agent-bridge/connect.html')){counted=true;invitationCount++;}};
      count();p.on('framenavigated',count);
    });return c;
  };
  context=await launch();let worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker');
  const id=new URL(worker.url()).host;
  const loaded=await worker.evaluate(()=>chrome.runtime.getManifest());
  assert.equal(loaded.content_security_policy.extension_pages,JSON.parse(sourceManifest).content_security_policy.extension_pages);
  assert.equal(loaded.permissions.includes('alarms'),false);
  await worker.evaluate(()=>chrome.storage.local.set({'feature.single-home-tab.enabled':false}));
  const home=await context.newPage();await home.goto(`chrome-extension://${id}/newtab.html`);
  await home.locator('.features-toggle').click();await home.getByRole('checkbox',{name:/^允许 Agent 访问书签/}).check();
  await home.waitForFunction(()=>document.querySelector('.agent-bridge-controls input[type=password]')?.value.startsWith('bm2.'));
  const token=await home.locator('input[aria-label="配对 Token"]').inputValue();
  assert.match(token,new RegExp(`^bm2\\.${id}\\.[a-f0-9]{64}$`));
  const config=JSON.parse(await home.locator('.agent-bridge-controls textarea').inputValue());assert.equal(config.mcpServers.bookmarks.env,undefined);
  await home.locator('.features-toggle').click();await home.locator('.agent-bridge-controls > summary').click();
  await home.locator('.agent-bridge-setup > summary').click();await home.getByRole('checkbox',{name:'在环境变量中预配 Token（可选）'}).check();
  assert.equal(JSON.parse(await home.locator('.agent-bridge-controls textarea').inputValue()).mcpServers.bookmarks.env.BOOKMARK_BRIDGE_TOKEN,token);
  await home.getByRole('checkbox',{name:'在环境变量中预配 Token（可选）'}).uncheck();
  await home.locator('.agent-bridge-setup > summary').click();
  if(process.env.BOOKMARK_TEST_SCREENSHOT)await home.locator('.agent-bridge-controls').screenshot({path:process.env.BOOKMARK_TEST_SCREENSHOT});
  assert.equal(await home.getByRole('button',{name:'保存并连接',exact:true}).count(),0);
  await sleep(1200);assert.equal(invitationCount,0);assert.equal(browserErrors.length,0);await home.close();
  const start=async supplied=>{
    const env={...process.env,BOOKMARK_BRIDGE_BROWSER:process.env.BROWSER_EXECUTABLE,BOOKMARK_BRIDGE_USER_DATA_DIR:profile};delete env.BOOKMARK_BRIDGE_TOKEN;delete env.BOOKMARK_BRIDGE_PROFILE;
    if(supplied)env.BOOKMARK_BRIDGE_TOKEN=supplied;
    const pkg=process.env.BOOKMARK_TEST_PACKAGE;
    transport=new StdioClientTransport({command:pkg?'npx':process.execPath,args:pkg?['-y','--package',pkg,'bookmark-agent-bridge','--stdio']:[fileURLToPath(new URL('./main.js',import.meta.url))],env,stderr:'pipe'});
    transport.stderr?.on('data',chunk=>stderr.push(String(chunk)));
    client=new Client({name:'real-agent-pairing-e2e',version:'1'});await client.connect(transport);
  };
  const closeClient=async()=>{await client?.close();await transport?.close();client=null;transport=null;};
  const call=async(name,args={})=>{const r=await client.callTool({name,arguments:args});if(r.isError)throw Error(JSON.stringify(r));return r.structuredContent;};
  await start();assert.equal((await client.listTools()).tools.length,8);
  assert.equal((await call('bridge_status')).connected,false);
  assert.equal((await client.callTool({name:'bookmarks_get',arguments:{}})).isError,true);
  assert.equal(invitationCount,0); // no env, no Token, no browser launch
  const paired=await call('bridge_pair',{token});assert.equal(paired.connected,true);assert.equal(paired.protocol,2);
  await until(()=>context.pages().every(p=>!p.url().includes(id))); // entry auto-closed
  assert.ok(invitationCount>=1);
  console.log('PASS runtime Token: MCP launches real browser entry; authenticated background; no page retained');
  const initial=await call('bookmarks_get'),parentId=initial.tree[0].children.find(n=>n.children&&!n.unmodifiable).id;
  const items=[{parentId,title:'Agent-initiated E2E',ref:'folder'},{parentId:'$folder',title:'A',url:'https://example.com/a'},{parentId:'$folder',title:'B',url:'https://example.com/b'}];
  const preview=await call('bookmarks_create',{items});assert.equal(preview.status,'preview');assert.equal((await call('bookmarks_get')).revision,initial.revision);
  const created=await call('bookmarks_create',{items,dryRun:false,expectedRevision:preview.revision});assert.equal(created.status,'applied');
  const [folder,a,b]=created.results.map(r=>r.node.id);
  await call('bookmarks_update',{items:[{id:a,title:'Renamed'},{id:b,title:'Second'}],dryRun:false});
  assert.deepEqual((await call('bookmarks_search',{queries:['Renamed','Second']})).results.map(x=>x.total),[1,1]);
  await call('bookmarks_move',{items:[{id:b,parentId:folder,index:0}],dryRun:false});assert.equal((await call('bookmarks_get',{ids:[folder],subtree:true})).results[0].node.children[0].id,b);
  const third=await call('bookmarks_create',{items:[{parentId:folder,title:'C',url:'https://example.com/c'}],dryRun:false}),c=third.results[0].node.id;
  const order=async target=>(await call('bookmarks_get',{ids:[target],subtree:true})).results[0].node.children.map(node=>node.id);
  const reorder=async(item,expected)=>{
    const preview=await call('bookmarks_move',{items:[item]});
    assert.equal(preview.status,'preview');
    await call('bookmarks_move',{items:[item],dryRun:false,expectedRevision:preview.revision});
    assert.deepEqual(await order(folder),expected,JSON.stringify(item));
  };
  // index is the position the node ends up at; Chrome's native move index means
  // something else for same-folder moves, so preview and apply must agree here.
  assert.deepEqual(await order(folder),[b,a,c]);
  await reorder({id:b,parentId:folder,index:2},[a,c,b]);
  await reorder({id:b,parentId:folder,index:0},[b,a,c]);
  await reorder({id:a,parentId:folder,index:2},[b,c,a]);
  await reorder({id:a,parentId:folder,index:1},[b,a,c]);
  await reorder({id:b,parentId:folder},[a,c,b]);
  await reorder({id:b,parentId:folder,index:1},[a,b,c]);
  console.log('PASS same-folder reorder: previewed position matches the applied order');
  assert.equal((await client.callTool({name:'bookmarks_remove',arguments:{items:[{id:folder}],dryRun:false}})).isError,true);
  await call('bookmarks_remove',{items:[{id:folder,recursive:true}],dryRun:false});assert.equal((await call('bookmarks_get',{ids:[folder]})).results[0].status,'not_found');
  await sleep(35000);assert.ok((await call('bookmarks_get')).tree.length);
  const blank=context.pages()[0]??await context.newPage(),cdp=await context.newCDPSession(blank);let versions=[];
  cdp.on('ServiceWorker.workerVersionUpdated',e=>{versions=e.versions;});await cdp.send('ServiceWorker.enable');
  const version=await until(()=>versions.find(v=>v.scriptURL?.includes(id)&&v.runningStatus==='running'));
  await cdp.send('ServiceWorker.stopWorker',{versionId:version.versionId});await cdp.detach();
  await until(async()=>!(await call('bridge_status')).connected);
  const beforeRecovery=invitationCount;assert.ok((await call('bookmarks_get')).tree.length);assert.ok(invitationCount>beforeRecovery);
  await until(()=>context.pages().every(p=>!p.url().includes(id)));
  console.log('PASS page-free CRUD, idle, killed worker: next Agent request re-establishes before dispatch');
  await context.close();context=await launch();await until(async()=>!(await call('bridge_status')).connected);
  assert.ok((await call('bookmarks_get')).tree.length);await until(()=>context.pages().every(p=>!p.url().includes(id)));
  await closeClient();await start(token);assert.equal((await call('bridge_status')).connected,false);
  assert.ok((await call('bookmarks_get')).tree.length); // env path, no bridge_pair
  await until(()=>context.pages().every(p=>!p.url().includes(id)));
  console.log('PASS browser restart; environment Token auto-pairs on first read');
  const controls=await context.newPage();await controls.goto(`chrome-extension://${id}/newtab.html`);await controls.locator('.features-toggle').click();
  await controls.getByRole('checkbox',{name:/^允许 Agent 访问书签/}).uncheck();await until(async()=>!(await call('bridge_status')).connected);
  assert.equal((await client.callTool({name:'bookmarks_get',arguments:{}})).isError,true);
  assert.equal((await client.callTool({name:'bookmarks_create',arguments:{items:[{parentId,title:'MUST NOT EXIST'}],dryRun:false}})).isError,true);
  // The switch is the only control: turning it back on is enough for the next
  // operation to re-establish access, with no separate re-authorization step.
  await controls.getByRole('checkbox',{name:/^允许 Agent 访问书签/}).check();
  assert.equal((await call('bookmarks_search',{queries:['MUST NOT EXIST']})).results[0].total,0);
  for(const page of context.pages().filter(p=>p.url().includes('/agent-bridge/connect.html')))await page.close();
  await controls.close();
  await closeClient();await start(token.slice(0,-1)+(token.endsWith('a')?'b':'a'));
  const bad=await client.callTool({name:'bookmarks_get',arguments:{}});assert.equal(bad.isError,true);assert.match(bad.content[0].text,/PAIR_TIMEOUT/);
  assert.equal((await call('bridge_status')).connected,false);
  const rejected=context.pages().find(p=>p.url().includes('/agent-bridge/connect.html'));assert.ok(rejected);assert.match(await rejected.locator('#status').textContent(),/INVALID_INVITATION/);await rejected.close();
  assert.ok(!stderr.join('').includes(token));assert.equal(browserErrors.length,0,JSON.stringify(browserErrors));
  console.log(JSON.stringify({realChromium:true,productManifestUnmodified:true,package:process.env.BOOKMARK_TEST_PACKAGE?'packed npm artifact':'local source',runtimeToken:true,envToken:true,realBrowserLauncher:true,dynamicPort:true,pageFreeCRUD:true,sameFolderReorder:true,workerRecovery:'Agent initiates on next operation',browserRestart:true,disable:'read/write denied; the switch alone restores access',wrongToken:'browser rejects, MCP reports timeout; no access',browserErrors:0,userProfileTouched:false,published:false},null,2));
}catch(error){
  console.error('E2E diagnostics',JSON.stringify({browserErrors,stderr,pages:await Promise.all((context?.pages()??[]).map(async p=>({url:p.url().split('#')[0],status:await p.locator('#status').textContent({timeout:500}).catch(()=>null)})))}));
  throw error;
}finally{
  await client?.close();await transport?.close();await context?.close();
  // A browser spawned by the MCP launcher can outlive this context and keep the
  // temp profile locked; never let cleanup hide the actual test result.
  await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500}).catch(error=>console.error(`cleanup left ${temp}: ${error.code}`));
}
