import {createServer} from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
import {validSecret} from './protocol.js';
const same=(a,b)=>!!a&&!!b&&a.length===b.length&&timingSafeEqual(a,b);
export async function createRelay({timeout=30000}={}){
  const path=`/bridge/${randomUUID()}`;
  const server=createServer((req,res)=>{res.writeHead(404);res.end();});
  const wss=new WebSocketServer({noServer:true,maxPayload:4*1024*1024});
  const sockets=new Set(),pending=new Map(),waiters=new Set();
  let peer=null,authorized=null,extensionId=null,expectedId=null,closed=false;
  server.on('upgrade',(req,socket,head)=>{
    if(!authorized||req.url!==path||req.headers.origin!==`chrome-extension://${expectedId}`||req.headers.host!==`127.0.0.1:${server.address().port}`||sockets.size>=4){socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');return;}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  function lose(ws,message){
    if(peer!==ws)return;
    peer=null;extensionId=null;
    for(const {reject,timer} of pending.values()){clearTimeout(timer);reject(Error(message));}
    pending.clear();
  }
  function rejectWaiters(message){for(const waiter of waiters)waiter.reject(Error(message));waiters.clear();}
  wss.on('connection',ws=>{
    sockets.add(ws);let receivedHello=false;
    const deadline=setTimeout(()=>ws.close(1008,'Handshake timeout'),10000);
    ws.on('error',()=>lose(ws,'DISCONNECTED_OUTCOME_UNKNOWN: read current state before retrying writes'));
    ws.on('close',()=>{clearTimeout(deadline);sockets.delete(ws);lose(ws,'DISCONNECTED_OUTCOME_UNKNOWN: read current state before retrying writes');});
    ws.on('message',raw=>{
      let msg;try{msg=JSON.parse(raw);}catch{ws.close(1008,'Invalid JSON');return;}
      if(!receivedHello){
        if(msg?.type!=='hello'||!validSecret(msg.token)||!same(Buffer.from(msg.token),authorized)){
          ws.send(JSON.stringify({type:'error',code:'TOKEN_MISMATCH'}));ws.close(1008,'Token mismatch');return;
        }
        if(peer){ws.send(JSON.stringify({type:'error',code:'ALREADY_CONNECTED'}));ws.close(1008,'Already connected');return;}
        receivedHello=true;clearTimeout(deadline);peer=ws;extensionId=expectedId;
        ws.send(JSON.stringify({type:'ready',protocol:2}));
        for(const waiter of waiters)waiter.resolve();waiters.clear();return;
      }
      if(peer!==ws||msg?.type!=='result'||typeof msg.id!=='string')return;
      const p=pending.get(msg.id);if(!p)return;
      clearTimeout(p.timer);pending.delete(msg.id);
      if(msg.error)p.reject(Error(String(msg.error)));else p.resolve(msg.result);
    });
  });
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  return{
    endpoint:`ws://127.0.0.1:${server.address().port}${path}`,
    status:()=>({connected:!!peer,authenticated:!!peer,extensionId,transport:'stdio + agent-initiated loopback WebSocket',protocol:2,port:server.address().port}),
    authorize(secret,id){
      if(closed)throw Error('SERVICE_CLOSED');
      if(!validSecret(secret)||!(/^[a-p]{32}$/.test(id)))throw Error('INVALID_TOKEN');
      if(expectedId===id&&same(Buffer.from(secret),authorized))return;
      if(peer){const old=peer;lose(old,'PAIRING_CHANGED_OUTCOME_UNKNOWN');old.close(1000,'Pairing changed');}
      for(const ws of sockets)ws.close(1000,'Pairing changed');
      authorized=Buffer.from(secret);expectedId=id;
    },
    waitForPeer(ms){
      if(closed)return Promise.reject(Error('SERVICE_CLOSED'));
      if(peer)return Promise.resolve();
      return new Promise((resolve,reject)=>{
        const waiter={resolve:()=>{clearTimeout(timer);resolve();},reject:error=>{clearTimeout(timer);reject(error);}};
        const timer=setTimeout(()=>{waiters.delete(waiter);reject(Error('PAIR_TIMEOUT: check the browser pairing page, access switch, Token, extension reload and browser profile'));},ms);
        waiters.add(waiter);
      });
    },
    cancelWait(message){rejectWaiters(message);},
    request(tool,args){
      if(!peer||peer.readyState!==WebSocket.OPEN)return Promise.reject(Error('NOT_CONNECTED: call bridge_pair with the extension Token'));
      if(pending.size>=32)return Promise.reject(Error('BUSY: too many pending requests'));
      const ws=peer,id=randomUUID();
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{lose(ws,'TIMEOUT_OUTCOME_UNKNOWN: read current state before retrying writes');ws.close(1011,'Request timeout');},timeout);
        pending.set(id,{resolve,reject,timer});
        ws.send(JSON.stringify({type:'request',id,tool,args}),error=>{if(error){lose(ws,'DISCONNECTED_OUTCOME_UNKNOWN');ws.close();}});
      });
    },
    async close(){
      if(closed)return;closed=true;
      authorized=null;rejectWaiters('SERVICE_CLOSED');if(peer)lose(peer,'DISCONNECTED_OUTCOME_UNKNOWN');
      for(const ws of sockets)ws.terminate();
      await new Promise(resolve=>wss.close(resolve));await new Promise(resolve=>server.close(resolve));
    },
  };
}
