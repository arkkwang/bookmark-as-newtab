// Feature-owned bookmark API. Real Chrome IDs are discovered by read(), never
// guessed from disk. Each atomic tool accepts an ordered batch and supports
// dryRun. Revision checks detect prior changes; Chrome has no transaction.
//
// Move index semantics
// --------------------
// `index` is the position the node ends up at (0 = first) in the destination,
// not Chrome's native move index. chrome.bookmarks.move interprets the same
// number against the list *before* the node is removed, so a same-parent move
// forward needs +1 to mean the same final position (BookmarkModel::Move does
// `if (index > old_index) index--`). simulate() resolves this per operation so
// the preview and the applied batch use one calculation.
const fail = (code) => { throw new Error(code); };
const text = (x) => typeof x === 'string' && x.length > 0 && x.length <= 8192;
const allowed = {
  create: ['op','parentId','title','url','index','ref'],
  update: ['op','id','title','url'],
  move: ['op','id','parentId','index'],
  remove: ['op','id','recursive'],
};
function validate(op) {
  if (!op || !allowed[op.op] || Object.keys(op).some(k=>!allowed[op.op].includes(k))) fail('INVALID_OPERATION');
  if (op.op !== 'create' && !text(op.id)) fail('INVALID_ID');
  if (['create','move'].includes(op.op) && !text(op.parentId)) fail('INVALID_PARENT');
  if (op.op === 'create' && typeof op.title !== 'string') fail('TITLE_REQUIRED');
  if (op.title !== undefined && (typeof op.title !== 'string' || op.title.length > 8192)) fail('INVALID_TITLE');
  if (op.op === 'update' && op.title === undefined && op.url === undefined) fail('EMPTY_UPDATE');
  if (op.index !== undefined && (!Number.isSafeInteger(op.index) || op.index < 0)) fail('INVALID_INDEX');
  if (op.ref !== undefined && !/^[a-zA-Z][\w-]{0,63}$/.test(op.ref)) fail('INVALID_REF');
  if (op.recursive !== undefined && typeof op.recursive !== 'boolean') fail('INVALID_RECURSIVE');
  if (op.url !== undefined) {
    if (!text(op.url)) fail('INVALID_URL');
    let u; try { u = new URL(op.url); } catch { fail('INVALID_URL'); }
    if (!['http:','https:','chrome:','chrome-extension:','file:','mailto:','ftp:'].includes(u.protocol)) fail('UNSAFE_URL');
  }
}
function indexTree(tree) {
  const map = new Map();
  function visit(nodes,parent=null,protectedParent=false) {
    nodes.forEach((node,index)=>{
      const protectedNode = protectedParent || !!node.unmodifiable;
      map.set(node.id,{node,parent,index,managed:protectedNode,root:!parent || !parent.parentId || !!node.folderType});
      if(node.children) visit(node.children,node,protectedNode);
    });
  }
  visit(tree); return map;
}
function simulate(source,operations) {
  if(!Array.isArray(operations) || !operations.length || operations.length>100) fail('OPERATIONS_REQUIRE_1_TO_100');
  const tree=structuredClone(source), refs=new Map(), changes=[], nativeIndexes=[];
  for(const [i,op] of operations.entries()) {
    validate(op);
    const map=indexTree(tree);
    const resolve=id=>id?.startsWith('$') ? refs.get(id.slice(1)) ?? fail('UNKNOWN_REF') : id;
    const hit=id=>map.get(resolve(id)) ?? fail('NODE_NOT_FOUND');
    const mutable=h=>{if(h.root || h.managed) fail('PROTECTED_NODE');};
    const parent=id=>{const h=hit(id); if(!h.node.children || !h.parent || h.managed) fail('INVALID_DESTINATION'); return h.node;};
    const insert=(p,n,index)=>{
      const at=index ?? p.children.length;
      if(at>p.children.length) fail('INDEX_OUT_OF_RANGE');
      p.children.splice(at,0,n); n.parentId=p.id;
      p.children.forEach((c,j)=>c.index=j);
    };
    const detach=h=>{ h.parent.children.splice(h.parent.children.indexOf(h.node),1); h.parent.children.forEach((c,j)=>c.index=j); };
    if(op.op==='create') {
      const p=parent(op.parentId), id=`@new:${i}`;
      if(op.ref && refs.has(op.ref)) fail('DUPLICATE_REF');
      const n={id,title:op.title,...(op.url===undefined?{children:[]}:{url:op.url})};
      insert(p,n,op.index); if(op.ref) refs.set(op.ref,id);
      changes.push({op:op.op,after:structuredClone(n)});nativeIndexes.push(op.index);
    } else {
      const h=hit(op.id); mutable(h);
      const before=structuredClone(h.node);
      if(op.op==='update') {
        if(op.url!==undefined && h.node.children) fail('CANNOT_CONVERT_FOLDER');
        for(const k of ['title','url']) if(op[k]!==undefined) h.node[k]=op[k];
      } else if(op.op==='move') {
        const p=parent(op.parentId);
        for(let n=p;n;n=map.get(n.parentId)?.node) if(n.id===h.node.id) fail('FOLDER_CYCLE');
        const sameParent=p===h.parent, from=h.index;
        detach(h); insert(p,h.node,op.index);
        nativeIndexes.push(op.index!==undefined&&sameParent&&op.index>from?op.index+1:op.index);
      } else {
        if(h.node.children?.length && !op.recursive) fail('FOLDER_NOT_EMPTY');
        detach(h);
      }
      changes.push({op:op.op,before,...(op.op==='remove'?{}:{after:structuredClone(h.node)})});nativeIndexes.push(undefined);
    }
  }
  return{changes,nativeIndexes};
}
async function fingerprint(tree) {
  const bytes=new TextEncoder().encode(JSON.stringify(tree));
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
}

const WRITES = {bookmarks_create:'create',bookmarks_update:'update',bookmarks_move:'move',bookmarks_remove:'remove'};
const bare = ({children,...node})=>node;
const object = x=>x && typeof x==='object' && !Array.isArray(x);
function keys(args, permitted){if(!object(args)||Object.keys(args).some(k=>!permitted.includes(k)))fail('INVALID_ARGUMENTS');}

export function createBookmarkService(api) {
  let active=true, queue=Promise.resolve();
  const live=()=>{if(!active)fail('DISCONNECTED');};
  async function invoke(name,args) {
    const kind=WRITES[name];
    if(!kind && !['bookmarks_get','bookmarks_search'].includes(name)) fail('UNKNOWN_TOOL');
    if(name==='bookmarks_get') {
      keys(args,['ids','subtree']);
      if(args.ids!==undefined && (!Array.isArray(args.ids)||!args.ids.length||args.ids.length>100||!args.ids.every(text)))fail('INVALID_IDS');
      if(args.subtree!==undefined && typeof args.subtree!=='boolean') fail('INVALID_SUBTREE');
    } else if(name==='bookmarks_search') {
      keys(args,['queries','limit']);
      if(!Array.isArray(args.queries)||!args.queries.length||args.queries.length>100||!args.queries.every(q=>text(q)&&q.length<=1024))fail('INVALID_QUERIES');
      if(args.limit!==undefined && (!Number.isInteger(args.limit)||args.limit<1||args.limit>200))fail('INVALID_LIMIT');
    } else {
      keys(args,['items','dryRun','expectedRevision']);
      if(!Array.isArray(args.items)||!args.items.length||args.items.length>100||args.items.some(x=>!object(x)||'op' in x))fail('ITEMS_REQUIRE_1_TO_100');
      if(args.dryRun!==undefined && typeof args.dryRun!=='boolean')fail('INVALID_DRY_RUN');
      if(args.expectedRevision!==undefined && !/^[a-f0-9]{64}$/.test(args.expectedRevision))fail('INVALID_REVISION');
    }
    const tree=await api.getTree();live();
    const revision=await fingerprint(tree), map=indexTree(tree);
    if(name==='bookmarks_get') {
      if(args.ids===undefined)return{tree,revision};
      return{revision,results:args.ids.map(id=>{const h=map.get(id);return h?{id,status:'found',node:args.subtree?h.node:bare(h.node)}:{id,status:'not_found'};})};
    }
    if(name==='bookmarks_search') {
      return{revision,results:args.queries.map(query=>{
        const q=query.toLowerCase(), matches=[...map.values()].map(h=>h.node)
          .filter(n=>`${n.title??''} ${n.url??''}`.toLowerCase().includes(q));
        return{query,total:matches.length,matches:matches.slice(0,args.limit??100).map(bare)};
      })};
    }
    if(args.expectedRevision!==undefined && args.expectedRevision!==revision)fail('STALE_REVISION');
    const operations=args.items.map(item=>({op:kind,...item}));
    const {changes,nativeIndexes}=simulate(tree,operations);live();
    if(args.dryRun!==false)return{status:'preview',revision,atomic:false,results:changes.map((change,index)=>({index,status:'preview',change}))};
    const refs=new Map(), results=[];
    const id=x=>x.startsWith('$') ? refs.get(x.slice(1)) ?? fail('UNKNOWN_REF') : x;
    for(const [index,op] of operations.entries()) {
      try {
        live();let node;
        if(kind==='create') {
          const {op:_,ref,...data}=op;
          node=await api.create({...data,parentId:id(data.parentId)});if(ref)refs.set(ref,node.id);
        } else if(kind==='update') {
          const {op:_,id:nodeId,...data}=op;node=await api.update(id(nodeId),data);
        } else if(kind==='move') {
          const native=nativeIndexes[index];
          node=await api.move(id(op.id),{parentId:id(op.parentId),...(native===undefined?{}:{index:native})});
        } else {
          await (op.recursive ? api.removeTree(id(op.id)) : api.remove(id(op.id)));node={id:id(op.id),removed:true};
        }
        results.push({index,status:'completed',node});
      } catch(error) {
        results.push({index,status:'failed',error:error.message});
        for(let j=index+1;j<operations.length;j++)results.push({index:j,status:'not_executed'});
        return{status:'partial_failure',revision,atomic:false,results,retrySafe:false};
      }
    }
    return{status:'applied',revision,atomic:false,results,retrySafe:false};
  }
  return {
    call(name,args={}) {
      const pending=queue.then(()=>{live();return invoke(name,args);});
      queue=pending.catch(()=>{});return pending;
    },
    dispose(){active=false;},
  };
}
