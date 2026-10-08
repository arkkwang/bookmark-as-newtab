// Shared browser/Node protocol. Tokens route to an extension without a hardcoded
// development extension ID. The secret never appears in a launch URL or log.
export const CONNECT_PATH='modules/features/agent-bridge/connect.html';
export const validSecret=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
export function accessToken(extensionId,secret){
  if(!/^[a-p]{32}$/.test(extensionId)||!validSecret(secret))throw Error('INVALID_TOKEN');
  return `bm2.${extensionId}.${secret}`;
}
export function parseToken(token){
  const match=typeof token==='string'&&/^bm2\.([a-p]{32})\.([a-f0-9]{64})$/.exec(token);
  if(!match)throw Error('INVALID_TOKEN: copy the complete Token from the updated extension (starts with bm2.)');
  return{extensionId:match[1],secret:match[2]};
}
export function validEndpoint(value){
  try{
    const url=new URL(value);
    return url.protocol==='ws:'&&url.hostname==='127.0.0.1'&&!!url.port&&Number(url.port)>0&&Number(url.port)<=65535&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/bridge\/[a-f0-9-]{36}$/.test(url.pathname)&&url.href===value;
  }catch{return false;}
}
const bytes=value=>new TextEncoder().encode(value);
const message=(endpoint,expires)=>bytes(`bookmark-bridge-v2\n${endpoint}\n${expires}`);
async function key(secret,usage){
  if(!validSecret(secret))throw Error('INVALID_TOKEN');
  return crypto.subtle.importKey('raw',bytes(secret),{name:'HMAC',hash:'SHA-256'},false,[usage]);
}
export async function signInvitation(secret,endpoint,expires){
  if(!validEndpoint(endpoint))throw Error('INVALID_ENDPOINT');
  const signature=await crypto.subtle.sign('HMAC',await key(secret,'sign'),message(endpoint,expires));
  return [...new Uint8Array(signature)].map(x=>x.toString(16).padStart(2,'0')).join('');
}
export async function verifyInvitation(secret,{endpoint,expires,proof},now=Date.now()){
  if(!validEndpoint(endpoint)||!Number.isSafeInteger(expires)||expires<now||expires>now+65000||!(/^[a-f0-9]{64}$/.test(proof??'')))return false;
  return crypto.subtle.verify('HMAC',await key(secret,'verify'),Uint8Array.from(proof.match(/../g),x=>parseInt(x,16)),message(endpoint,expires));
}
