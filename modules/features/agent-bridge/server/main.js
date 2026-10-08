#!/usr/bin/env node
import {StdioServerTransport} from '@modelcontextprotocol/sdk/server/stdio.js';
import {createBridge} from './bridge.js';
import {createMcpServer} from './mcp.js';
let close,closing=false;
async function shutdown(){if(closing)return;closing=true;await close?.();}
try{
  const bridge=await createBridge({initialToken:process.env.BOOKMARK_BRIDGE_TOKEN||null});
  const server=createMcpServer(bridge);
  close=async()=>{await bridge.close();await server.close();};
  await server.connect(new StdioServerTransport());
  server.server.onclose=()=>void shutdown();process.stdin.once('end',()=>void shutdown());
}catch(error){console.error(`Bookmark Bridge failed: ${error.message}`);process.exit(1);}
process.once('SIGINT',()=>void shutdown());process.once('SIGTERM',()=>void shutdown());
