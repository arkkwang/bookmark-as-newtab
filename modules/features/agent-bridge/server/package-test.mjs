// Package AND exercise the exact archive through npx, real stdio and Chrome.
// Requires the same PLAYWRIGHT_MODULE/BROWSER_EXECUTABLE as browser-test.mjs.
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
const temp=await mkdtemp(join(tmpdir(),'bookmark-package-v2-'));
const npmCli=process.env.NPM_CLI??join(dirname(process.execPath),'node_modules/npm/bin/npm-cli.js');
try{
  const [pack]=JSON.parse(execFileSync(process.execPath,[npmCli,'pack','--json','--pack-destination',temp],{cwd:fileURLToPath(new URL('.',import.meta.url)),encoding:'utf8'}));
  assert.deepEqual(pack.files.map(f=>f.path).sort(),['README.md','main.js','mcp.js','package.json','relay.js','bridge.js','browser.js','protocol.js','tools.js'].sort());
  await new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,[fileURLToPath(new URL('./browser-test.mjs',import.meta.url))],{cwd:temp,env:{...process.env,BOOKMARK_TEST_PACKAGE:join(temp,pack.filename)},stdio:'inherit'});
    child.once('error',reject);child.once('exit',code=>code===0?resolve():reject(Error(`Packed browser test exited ${code}`)));
  });
  console.log(JSON.stringify({package:pack.id,files:pack.files.map(f=>f.path),outsideCheckout:true,npx:true,realBrowser:true,published:false},null,2));
}finally{await rm(temp,{recursive:true,force:true,maxRetries:3,retryDelay:300});}
