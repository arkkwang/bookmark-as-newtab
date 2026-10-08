import {accessToken,validSecret,parseToken} from './server/protocol.js';
export const ENABLED_KEY='feature.agent-bridge.enabled';
export const STATUS_KEY='feature.agent-bridge.status';
export const TOKEN_KEY='feature.agent-bridge.token';
export const validToken=validSecret;
export const generateToken=()=>[...crypto.getRandomValues(new Uint8Array(32))].map(x=>x.toString(16).padStart(2,'0')).join('');
export {accessToken};
export function mcpConfig(token,{includeToken=false}={}){
  if(includeToken)parseToken(token);
  return{mcpServers:{bookmarks:{command:'npx',args:['-y','--package','@arkkwang/bookmark-agent-bridge@latest','bookmark-agent-bridge','--stdio'],...(includeToken?{env:{BOOKMARK_BRIDGE_TOKEN:token}}:{})}}};
}
