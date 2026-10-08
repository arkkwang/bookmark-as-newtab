// Reproduce stale manifest and missing runtime receiver in isolated profiles.
// Product files are unchanged; intentionally broken fixtures only live in temp.
import assert from 'node:assert/strict';
import {mkdtemp,cp,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
const {chromium}=await import(process.env.PLAYWRIGHT_MODULE?pathToFileURL(process.env.PLAYWRIGHT_MODULE).href:'playwright-core');
const root=fileURLToPath(new URL('../../../../',import.meta.url));
for(const scenario of ['stale-manifest','missing-receiver']){
  const temp=await mkdtemp(join(tmpdir(),'bookmark-upgrade-'));let context;
  try{
    const extension=join(temp,'extension');
    await cp(root,extension,{recursive:true,filter:p=>!p.split(/[\\/]/).some(x=>['node_modules','.git','.playwright-mcp','.playwright-cli'].includes(x))});
    const manifestPath=join(extension,'manifest.json'),manifest=JSON.parse(await readFile(manifestPath,'utf8'));
    // A registration-only worker permits discovering this isolated fixture's ID.
    await writeFile(join(extension,manifest.background.service_worker),'chrome.runtime.onInstalled.addListener(()=>{});');
    if(scenario==='stale-manifest'){
      manifest.content_security_policy.extension_pages="script-src 'self'; object-src 'self'; connect-src 'self'";
      await writeFile(manifestPath,JSON.stringify(manifest));
    }
    context=await chromium.launchPersistentContext(join(temp,'profile'),{headless:true,executablePath:process.env.BROWSER_EXECUTABLE,args:[`--disable-extensions-except=${extension}`,`--load-extension=${extension}`]});
    const worker=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker'),id=new URL(worker.url()).host;
    const page=await context.newPage(),errors=[];page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.goto(`chrome-extension://${id}/newtab.html`);await page.locator('.features-toggle').click();await page.getByRole('checkbox',{name:/^允许 Agent 访问书签/}).check();
    await page.waitForFunction(()=>document.querySelector('.agent-bridge-controls [role=status]')?.textContent.includes('重新加载'));
    const text=await page.locator('.agent-bridge-controls [role=status]').textContent();
    assert.match(text,scenario==='stale-manifest'?/manifest 尚未更新/:/后台不可用/);
    assert.equal(await page.locator('.agent-bridge-controls button').first().isDisabled(),true);
    assert.equal(errors.length,0,JSON.stringify(errors));
    console.log(`PASS ${scenario}: actionable reload guidance, no feature setup crash or socket attempt`);
  }catch(error){console.error('fixture failure',scenario,await Promise.all((context?.pages()??[]).map(async p=>({url:p.url(),text:await p.locator('body').innerText({timeout:500}).catch(()=>null)}))));throw error;}finally{await context?.close();await rm(temp,{recursive:true,force:true,maxRetries:5,retryDelay:500});}
}
