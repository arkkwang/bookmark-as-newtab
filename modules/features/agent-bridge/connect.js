// The signed invitation contains no Token. Remove it from the current address
// immediately; the background validates expiry, HMAC, replay and local permission.
const params=new URLSearchParams(location.hash.slice(1));
history.replaceState(null,'',location.pathname);
const status=document.getElementById('status');
try{
  const response=await chrome.runtime.sendMessage({type:'agent-bridge:invitation',invitation:{endpoint:params.get('endpoint'),expires:Number(params.get('expires')),proof:params.get('proof')}});
  if(!response?.success)throw Error(response?.error??'后台未返回配对结果');
  status.textContent='已配对，Agent 可访问书签。';
  const tab=await chrome.tabs.getCurrent();if(tab?.id)await chrome.tabs.remove(tab.id);
}catch(error){
  const missing=/Receiving end does not exist|Could not establish connection/.test(error.message);
  status.textContent=missing?'扩展后台未启动。请在 chrome://extensions 中重新加载此扩展（仅刷新新标签页不够），再让 Agent 配对。':error.message;
}
