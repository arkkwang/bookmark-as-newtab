// Background-only transport. Never replay operations after an unknown outcome.
import {createBookmarkService} from './bookmarks.js';
export function connectBridge({token,api,authorize=async()=>true,onStatus=()=>{},onDisconnect=()=>{},WebSocketClass=WebSocket,url,heartbeatMs=20000,handshakeMs=10000}) {
  let socket,ready=false,closed=false,heartbeat=null,deadline=null;
  const report=(state,text)=>onStatus({state,text});
  const guarded={};
  for(const name of ['getTree','create','update','move','remove','removeTree'])guarded[name]=async(...args)=>{
    if(!await authorize()||closed||!ready)throw Error('ACCESS_DISABLED');
    return api[name](...args);
  };
  const service=createBookmarkService(guarded),seen=new Set();
  const close=()=>{
    if(closed)return;
    closed=true;ready=false;
    clearInterval(heartbeat);clearTimeout(deadline);service.dispose();socket?.close();
  };
  const fail=(state,text)=>{if(closed)return;report(state,text);close();onDisconnect();};
  try{socket=new WebSocketClass(url);}catch{
    // Defer notification until the caller has installed the returned disposer.
    queueMicrotask(()=>fail('waiting','Agent 接入失败 · 请检查扩展 CSP 和 MCP 版本，并重新配对'));return close;
  }
  deadline=setTimeout(()=>fail('waiting','Agent 配对超时 · 请检查 MCP 启动日志后重新配对'),handshakeMs);
  socket.onopen=async()=>{
    if(closed)return;
    let allowed=false;try{allowed=await authorize();}catch{}
    if(closed)return;
    if(!allowed){fail('disabled','访问已关闭，请先开启访问后重新配对');return;}
    socket.send(JSON.stringify({type:'hello',token}));
    // Chrome 116+: WebSocket activity resets the worker idle timer.
    heartbeat=setInterval(()=>{
      if(!closed&&socket.readyState===1){
        try{socket.send(JSON.stringify({type:'keepalive'}));}catch{fail('waiting','等待 Agent 使用 · 通信中断，请让 Agent 重新发起访问');}
      }
    },heartbeatMs);
  };
  socket.onerror=()=>fail('waiting','Agent 配对失败 · 无法访问邀请中的本机服务，请检查 MCP 日志后重新配对');
  socket.onclose=()=>fail('waiting','等待 Agent 使用 · 本机服务已退出或通信中断，请让 Agent 重新发起访问');
  socket.onmessage=async event=>{
    if(closed)return;
    let msg;try{msg=JSON.parse(event.data);}catch{fail('error','Agent 通信协议错误，请检查 MCP 版本');return;}
    if(msg?.type==='error'){
      fail('error',msg.code==='TOKEN_MISMATCH'?'Token 不匹配 · 请复制当前 Token 交给 Agent 重新配对':msg.code==='ALREADY_CONNECTED'?'当前服务已有活跃通道，请勿重复配对':`Agent 访问被拒绝：${msg.code}`);return;
    }
    if(msg?.type==='ready'&&msg.protocol===2){
      clearTimeout(deadline);ready=true;report('available','Agent 可访问书签');return;
    }
    if(!ready||msg?.type!=='request'||typeof msg.id!=='string')return;
    if(seen.has(msg.id)){fail('error','重复请求已拦截 · 请让 Agent 读取当前状态，勿盲目重试写入');return;}
    if(seen.size>=10000){fail('waiting','正在更新内部会话 · 未重试任何书签操作');return;}
    seen.add(msg.id);
    let response;
    try{response={type:'result',id:msg.id,result:await service.call(msg.tool,msg.args)};}
    catch(error){response={type:'result',id:msg.id,error:error.message};}
    if(!closed&&socket.readyState===1){
      try{socket.send(JSON.stringify(response));}catch{fail('waiting','通信中断 · 操作结果可能未知，请先读取当前书签');}
    }
  };
  return close;
}
