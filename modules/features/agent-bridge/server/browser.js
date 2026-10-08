import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
import {join} from 'node:path';
// Like Playwright's extension launcher: open an extension entry in the chosen
// browser/profile. Never terminate/reload the browser or attach a debug port.
export function browserCommand(env=process.env,platform=process.platform){
  if(env.BOOKMARK_BRIDGE_BROWSER)return env.BOOKMARK_BRIDGE_BROWSER;
  const paths=platform==='win32'?
    [env.PROGRAMFILES,env['PROGRAMFILES(X86)'],env.LOCALAPPDATA].filter(Boolean).map(p=>join(p,'Google','Chrome','Application','chrome.exe')):
    platform==='darwin'?['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']:
    ['/usr/bin/google-chrome','/usr/bin/google-chrome-stable','/usr/bin/chromium','/usr/bin/chromium-browser'];
  const found=paths.find(p=>existsSync(p));
  if(!found)throw Error('BROWSER_NOT_FOUND: set BOOKMARK_BRIDGE_BROWSER to the Chrome/Chromium executable that has the extension');
  return found;
}
export async function openConnectPage(url,env=process.env){
  const executable=browserCommand(env),args=[];
  if(env.BOOKMARK_BRIDGE_USER_DATA_DIR)args.push(`--user-data-dir=${env.BOOKMARK_BRIDGE_USER_DATA_DIR}`);
  if(env.BOOKMARK_BRIDGE_PROFILE)args.push(`--profile-directory=${env.BOOKMARK_BRIDGE_PROFILE}`);
  args.push(url);
  await new Promise((resolve,reject)=>{
    const child=spawn(executable,args,{shell:false,detached:true,windowsHide:true,stdio:'ignore'});
    child.once('error',()=>reject(Error('BROWSER_LAUNCH_FAILED: check BOOKMARK_BRIDGE_BROWSER and profile settings')));
    child.once('spawn',()=>{child.unref();resolve();});
  });
}
