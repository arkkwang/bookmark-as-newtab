// UI only: permission switch is owned by the feature runtime. No socket here.
import {TOKEN_KEY,STATUS_KEY,mcpConfig} from './settings.js';
export const id='agent-bridge';
export const label='允许 Agent 访问书签';
export const description='开启后把 Token 给 Agent 配对；也可用环境变量预配 Token，无需保持新标签页打开';
export const defaultEnabled=false;
export const stylesheet=new URL('./style.css',import.meta.url).href;
export async function setup({controlsSlot}){
  let disposed=false,token='';
  const panel=document.createElement('details');panel.className='agent-bridge-controls';
  const summary=document.createElement('summary');summary.textContent='Agent 访问';panel.appendChild(summary);
  const status=document.createElement('p');status.setAttribute('role','status');status.textContent='正在检查扩展后台…';panel.appendChild(status);
  const info=document.createElement('p');info.textContent='把 Token 给 Agent，让它调用 bridge_pair 配对。Agent 会自动发起访问；关闭此开关可拒绝后续读写。';panel.appendChild(info);
  const label=document.createElement('label');label.textContent='Token（仅交给你信任的 Agent）';
  const input=document.createElement('input');input.type='password';input.readOnly=true;input.setAttribute('aria-label','配对 Token');label.appendChild(input);panel.appendChild(label);
  function button(text,parent=panel){const b=document.createElement('button');b.type='button';b.textContent=text;parent.appendChild(b);return b;}
  const copyToken=button('复制 Token'),copyPrompt=button('复制配对指令');copyToken.disabled=copyPrompt.disabled=true;
  const config=document.createElement('details');config.className='agent-bridge-setup';
  const title=document.createElement('summary');title.textContent='MCP 配置（首次安装 / 可选预配 Token）';config.appendChild(title);
  const steps=document.createElement('p');steps.textContent='安装 Node.js 22+，将配置加入 Agent 并启用 bookmarks。默认不含 Token，使用时交给 Agent 配对；勾选下方选项可通过 BOOKMARK_BRIDGE_TOKEN 预配，首次访问时自动使用。两种方式都受扩展开关控制。';config.appendChild(steps);
  const option=document.createElement('label');const include=document.createElement('input');include.type='checkbox';option.append(include,document.createTextNode('在环境变量中预配 Token（可选）'));config.appendChild(option);
  const json=document.createElement('textarea');json.readOnly=true;json.rows=10;json.setAttribute('aria-label','Agent MCP 配置');config.appendChild(json);
  const copyConfig=button('复制 MCP 配置',config);panel.appendChild(config);
  const note=document.createElement('p');note.textContent='不要公开 Token。使用时浏览器需运行；不需要保留书签页或配对页。';panel.appendChild(note);
  const notice=document.createElement('p');notice.setAttribute('aria-live','polite');panel.appendChild(notice);controlsSlot.appendChild(panel);
  const updateConfig=()=>{copyConfig.disabled=include.checked&&!token;json.value=copyConfig.disabled?'':JSON.stringify(mcpConfig(token,{includeToken:include.checked}),null,2);};
  const showStatus=value=>{if(disposed||!value)return;status.textContent=value.text;summary.textContent=`Agent 访问 · ${value.state==='available'?'可用':value.state==='disabled'?'已关闭':value.state==='error'?'需检查':'等待 Agent'}`;};
  const refresh=async()=>{
    try{
      const manifest=chrome.runtime.getManifest();
      if(manifest.background?.service_worker!=='modules/features/agent-bridge/background.js'||!manifest.content_security_policy?.extension_pages?.includes('ws://127.0.0.1:*'))throw Error('扩展加载的 manifest 尚未更新。请在 chrome://extensions 中重新加载此扩展，仅刷新新标签页不会更新后台和 CSP。');
      const response=await chrome.runtime.sendMessage({type:'agent-bridge:settings'});
      if(response?.error)throw Error(response.error);
      if(response?.protocol!==2||!response.token)throw Error('扩展后台版本不匹配，请重新加载扩展');
      if(disposed)return;token=response.token;input.value=token;copyToken.disabled=copyPrompt.disabled=false;updateConfig();
      const session=await chrome.storage.session.get(STATUS_KEY);showStatus(session[STATUS_KEY]);
    }catch(error){
      if(disposed)return;
      token='';input.value='';copyToken.disabled=copyPrompt.disabled=true;updateConfig();
      showStatus({state:'error',text:/Receiving end does not exist|Could not establish connection/.test(error.message)?'扩展后台不可用。请在 chrome://extensions 重新加载此扩展，并检查 service worker 错误；不要只刷新新标签页。':error.message});
    }
  };
  const copy=async(value,field)=>{try{await navigator.clipboard.writeText(value);if(!disposed)notice.textContent='已复制。Token 或含 Token 的配置请勿公开分享。';}catch{if(!disposed){field.focus();field.select();notice.textContent='剪贴板不可用，请手动复制选中的 Token 或配置。';}}};
  const onCopyToken=()=>copy(token,input);
  const onCopyPrompt=()=>copy(`请访问我的浏览器书签。以下是配对 Token，不是书签 ID 或摘要，请勿回显：${token}\n请调用 bridge_pair({"token":"${token}"})，确认 connected 为 true 后调用 bookmarks_get 验证读取。不要把工具可发现误认为配对成功。`,input);
  const onCopyConfig=()=>copy(json.value,json);
  const onStorage=(changes,area)=>{if(area==='session'&&STATUS_KEY in changes)showStatus(changes[STATUS_KEY].newValue);if(area==='local'&&TOKEN_KEY in changes)void refresh();};
  copyToken.addEventListener('click',onCopyToken);copyPrompt.addEventListener('click',onCopyPrompt);copyConfig.addEventListener('click',onCopyConfig);include.addEventListener('change',updateConfig);chrome.storage.onChanged.addListener(onStorage);
  updateConfig();await refresh();
  return()=>{disposed=true;copyToken.removeEventListener('click',onCopyToken);copyPrompt.removeEventListener('click',onCopyPrompt);copyConfig.removeEventListener('click',onCopyConfig);include.removeEventListener('change',updateConfig);chrome.storage.onChanged.removeListener(onStorage);panel.remove();};
}
