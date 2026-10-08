// Passive access provider. No startup socket, fixed port, polling or alarms.
// The Agent opens a signed invitation only after its relay is listening.
import {connectBridge} from './connection.js';
import {ENABLED_KEY,TOKEN_KEY,STATUS_KEY,validToken,generateToken,accessToken} from './settings.js';
import {CONNECT_PATH,verifyInvitation} from './server/protocol.js';
const USED_KEY='feature.agent-bridge.usedInvitations';
let active=null,epoch=0,work=Promise.resolve(),statusWrites=Promise.resolve();
function publish(status){
  statusWrites=statusWrites.then(()=>chrome.storage.session.set({[STATUS_KEY]:status})).catch(console.error);
}
function stop(){const previous=active;active=null;previous?.stop?.();previous?.reject?.(Error('ACCESS_DISABLED: 访问开关已关闭'));}
async function ensureToken(){
  const saved=await chrome.storage.local.get(TOKEN_KEY);
  if(validToken(saved[TOKEN_KEY]))return saved[TOKEN_KEY];
  const legacy=await chrome.storage.session.get('feature.agent-bridge.sessionToken');
  const secret=validToken(legacy['feature.agent-bridge.sessionToken'])?legacy['feature.agent-bridge.sessionToken']:generateToken();
  await chrome.storage.local.set({[TOKEN_KEY]:secret});
  await chrome.storage.session.remove('feature.agent-bridge.sessionToken');return secret;
}
// Serialize token initialization, not active operations or runtime messages.
function initialize(){const next=work.then(ensureToken);work=next.catch(()=>{});return next;}
async function idleStatus(){
  const saved=await chrome.storage.local.get(ENABLED_KEY);
  if(!active)publish(saved[ENABLED_KEY]===true?{state:'waiting',text:'已允许访问 · 复制 Token 给 Agent，由 Agent 发起配对'}:{state:'disabled',text:'已关闭 Agent 访问'});
}
let accepting=false;
async function accept(invitation){
  if(accepting)throw Error('PAIR_BUSY: 另一个配对请求正在处理');
  accepting=true;
  try{
    const version=epoch,secret=await initialize();
    if(!await verifyInvitation(secret,invitation))throw Error('INVALID_INVITATION: Token 不匹配、邀请过期或地址无效；请复制当前 Token 重新配对');
    const saved=await chrome.storage.local.get([ENABLED_KEY,TOKEN_KEY]);
    if(version!==epoch||saved[ENABLED_KEY]!==true||saved[TOKEN_KEY]!==secret)throw Error('ACCESS_DISABLED: 请先开启“允许 Agent 访问书签”');
    if(active)throw Error('SESSION_BUSY: 当前已有 Agent 使用书签；如需更换，先关闭再开启访问开关');
    const storage=await chrome.storage.session.get(USED_KEY);
    const recent=(storage[USED_KEY]??[]).filter(x=>x.expires>=Date.now());
    if(recent.some(x=>x.proof===invitation.proof))throw Error('INVITATION_USED: 请让 Agent 重新发起配对');
    if(recent.length>=64)throw Error('PAIR_RATE_LIMIT: 配对请求过多，请稍后重试');
    await chrome.storage.session.set({[USED_KEY]:[...recent,{proof:invitation.proof,expires:invitation.expires}]});
    if(version!==epoch)throw Error('ACCESS_DISABLED');
    return await new Promise((resolve,reject)=>{
      const session={stop:null,reject};active=session;
      session.stop=connectBridge({token:secret,url:invitation.endpoint,api:chrome.bookmarks,
        authorize:async()=>{
          const current=await chrome.storage.local.get([ENABLED_KEY,TOKEN_KEY]);
          return active===session&&current[ENABLED_KEY]===true&&current[TOKEN_KEY]===secret;
        },
        onStatus:status=>{
          if(active!==session)return;publish(status);
          if(status.state==='available'){session.reject=null;resolve({success:true});}
        },
        onDisconnect:()=>{
          if(active!==session)return;active=null;session.reject=null;
          reject(Error('PAIR_FAILED: 后台未建立已认证通道，请检查扩展错误及 MCP 版本'));
        },
      });
    });
  }finally{accepting=false;}
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!(ENABLED_KEY in changes||TOKEN_KEY in changes))return;
  epoch++;
  if(TOKEN_KEY in changes||changes[ENABLED_KEY]?.newValue!==true)stop();
  void idleStatus();
});
chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(sender.id!==chrome.runtime.id)return;
  let operation;
  if(message?.type==='agent-bridge:settings'){
    operation=initialize().then(secret=>({token:accessToken(chrome.runtime.id,secret),protocol:2}));
  }else if(message?.type==='agent-bridge:invitation'&&sender.url?.split(/[?#]/)[0]===chrome.runtime.getURL(CONNECT_PATH)){
    operation=accept(message.invitation);
  }else return;
  void operation.then(respond,error=>respond({error:error.message}));return true;
});
void initialize().then(idleStatus,error=>publish({state:'error',text:`访问设置初始化失败：${error.message}`}));
