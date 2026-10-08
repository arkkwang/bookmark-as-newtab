import {z} from 'zod';
const id=z.string().min(1).max(8192), title=z.string().max(8192), index=z.number().int().nonnegative();
const batch=schema=>z.array(schema.strict()).min(1).max(100);
const write=item=>({items:batch(item),dryRun:z.boolean().default(true).describe('Default true: preview only. Set false explicitly to write.'),expectedRevision:z.string().regex(/^[a-f0-9]{64}$/).optional().describe('Revision from get/search/dryRun; reject if bookmarks changed. Recommended for writes.')});
const desc=' Ordered batch; validates all items before writing, then stops on first runtime failure. Results distinguish completed/failed/not_executed. Not transactional; never retry writes blindly after timeout.';
export const definitions=[
  {name:'bookmarks_get',description:'Read live Chrome bookmarks. Omit ids for entire tree (discover real container/node IDs); ids accepts 1–100 exact IDs. No disk/profile access.',inputSchema:{ids:z.array(id).min(1).max(100).optional(),subtree:z.boolean().default(false)}},
  {name:'bookmarks_search',description:'Batch case-insensitive substring searches over bookmark/folder title and URL. Returns exact node IDs, per-query total, bounded matches and revision.',inputSchema:{queries:z.array(z.string().min(1).max(1024)).min(1).max(100),limit:z.number().int().min(1).max(200).default(100)}},
  {name:'bookmarks_create',description:'Create bookmarks (url supplied) or folders (url omitted). An earlier item may declare ref and later parentId may use $ref. Returned node.id is the actual Chrome ID.'+desc,inputSchema:write(z.object({parentId:id,title,url:id.optional(),index:index.optional(),ref:z.string().regex(/^[a-zA-Z][\w-]{0,63}$/).optional()}))},
  {name:'bookmarks_update',description:'Update exact IDs: title and/or URL. Cannot convert folders into bookmarks or touch managed/root nodes.'+desc,inputSchema:write(z.object({id,title:title.optional(),url:id.optional()}))},
  {name:'bookmarks_move',description:'Move exact IDs into parentId folders. index is the zero-based position the node ends up at (0 = first) in the destination, resolved for you against Chrome\'s native move semantics; omit it to append to the end. Operations use input order, not an automatic sort.'+desc,inputSchema:write(z.object({id,parentId:id,index:index.optional()}))},
  {name:'bookmarks_remove',description:'Delete exact IDs. Nonempty folders require recursive:true; default false. No automatic dedupe or URL-based mass deletion. Deletion has no built-in undo.'+desc,inputSchema:write(z.object({id,recursive:z.boolean().default(false)}))},
];
