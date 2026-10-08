import {createRelay} from './relay.js';
import {parseToken,signInvitation,CONNECT_PATH} from './protocol.js';
import {openConnectPage} from './browser.js';
export async function createBridge({initialToken=null,openPage=openConnectPage,pairTimeout=20000,requestTimeout=30000}={}){
  // Environment credentials and runtime credentials use the exact same path.
  if(initialToken)parseToken(initialToken);
  let credential=initialToken,pairing=null,closed=false;
  const relay=await createRelay({timeout:requestTimeout});
  async function establish(token){
    const {secret,extensionId}=parseToken(token);
    if(closed)throw Error('SERVICE_CLOSED');
    relay.authorize(secret,extensionId);
    if(relay.status().connected)return relay.status();
    const expires=Date.now()+60000,proof=await signInvitation(secret,relay.endpoint,expires);
    if(closed)throw Error('SERVICE_CLOSED');
    const url=new URL(`chrome-extension://${extensionId}/${CONNECT_PATH}`);
    url.hash=new URLSearchParams({endpoint:relay.endpoint,expires:String(expires),proof}).toString();
    const waiting=relay.waitForPeer(pairTimeout);
    // Install a rejection handler before browser launch; never leave a waiter
    // unhandled if spawning fails, times out or the MCP client exits.
    void waiting.catch(()=>{});
    try{await openPage(url.href);await waiting;return relay.status();}
    catch(error){relay.cancelWait('PAIR_CANCELLED');throw error;}
  }
  async function pair(token){
    parseToken(token);
    if(pairing){if(credential!==token)throw Error('PAIR_BUSY: another pairing is in progress');return pairing;}
    credential=token;
    const current=establish(token);pairing=current;
    try{return await current;}finally{if(pairing===current)pairing=null;}
  }
  return{
    status:()=>({...relay.status(),preconfigured:!!initialToken,availability:relay.status().connected?'Bookmark access ready':'Pass the extension Token to bridge_pair, or set BOOKMARK_BRIDGE_TOKEN before starting MCP'}),
    pair,
    async request(tool,args){
      if(closed)throw Error('SERVICE_CLOSED');
      if(!relay.status().connected){
        if(!credential)throw Error('AUTH_REQUIRED: copy the extension Token and call bridge_pair({token}); optional BOOKMARK_BRIDGE_TOKEN is also supported');
        await pair(credential);
      }
      // Re-establish only before dispatch, NEVER replay an operation after send.
      return relay.request(tool,args);
    },
    async close(){closed=true;credential=null;await relay.close();},
  };
}
