import type { Coordinator } from './coordinator.js';
import { unpack } from './coordinator.js';
import { AppError, integer, type Kind } from './model.js';
export type Filters = Record<string,string | undefined>;
export async function list(c:Coordinator,kind:Kind,f:Filters) {
  const limit=integer(f.limit ?? 25,'limit',100),offset=integer(f.offset ?? 0,'offset',10000);
  if(!limit)throw new AppError('limit must be positive');
  const allowed=['limit','offset','id','from','to',...(kind==='users'?['uid','region','name']:kind==='articles'?['aid','category','title']:['uid','aid'])];
  for(const key of Object.keys(f))if(!allowed.includes(key))throw new AppError(`Unknown filter: ${key}`);
  const where:string[]=[],args:unknown[]=[];
  const exact=kind==='users'?['id','uid','region']:kind==='articles'?['id','aid','category']:['id','uid','aid'];
  for(const key of exact)if(f[key]){where.push(`\`${key}\`=?`);args.push(key==='region'&&f[key]==='HongKong'?'Hong Kong':f[key]);}
  const text=kind==='users'?'name':kind==='articles'?'title':null;
  if(text&&f[text]){where.push(`\`${text}\` LIKE ?`);args.push('%'+f[text]+'%');}
  if(f.from){where.push('timestamp>=?');args.push(integer(f.from,'from'));}
  if(f.to){where.push('timestamp<?');args.push(integer(f.to,'to'));}
  const sql=where.length?' WHERE '+where.join(' AND '):'';
  let sites=kind==='articles'?[1]:[0,1];
  if(kind==='articles'&&f.category==='science')sites=[0];
  if(kind==='users'&&f.region)sites=[f.region==='Beijing'?0:1];
  if(kind==='reads'&&f.uid){const owner=await c.find('users','uid',f.uid);sites=owner?[owner.site]:[];}
  const partial=await Promise.all(sites.map(async site=>({
    total:Number((await c.db.rows(site,`SELECT COUNT(*) AS n FROM \`${kind}\`${sql}`,args))[0].n),
    rows:await c.db.rows(site,`SELECT * FROM \`${kind}\`${sql} ORDER BY timestamp DESC,id DESC LIMIT ?`,[...args,offset+limit]),
  })));
  const rows=partial.flatMap(x=>x.rows).sort((a,b)=>Number(b.timestamp)-Number(a.timestamp)||b.id.localeCompare(a.id)).slice(offset,offset+limit).map(unpack);
  if(kind==='reads'&&rows.length){
    const uids=[...new Set(rows.map(r=>r.uid))],aids=[...new Set(rows.map(r=>r.aid))];
    const users=(await Promise.all([0,1].map(site=>c.db.rows(site,'SELECT uid,name FROM users WHERE uid IN (?)',[uids])))).flat();
    const articles=await c.db.rows(1,'SELECT aid,title,category FROM articles WHERE aid IN (?)',[aids]);
    const um=new Map(users.map(r=>[r.uid,r.name])),am=new Map(articles.map(r=>[r.aid,r]));
    rows.forEach(r=>{r.userName=um.get(r.uid)??'';r.articleTitle=am.get(r.aid)?.title??'';r.articleCategory=am.get(r.aid)?.category??'';});
  }
  return {rows,total:partial.reduce((n,x)=>n+x.total,0),limit,offset,sites:sites.map(s=>s+1)};
}
export async function detail(c:Coordinator,aid:string){
  const result=await c.find('articles','aid',aid);if(!result)throw new AppError('Article not found',404);
  const state=await c.state();
  const local=(await c.db.rows(0,'SELECT generation FROM control WHERE id=1'))[0];
  const dirty=Boolean(state.dirty)||!state.generation||state.generation!==local.generation;
  const stats=dirty?null:(await c.db.rows(1,'SELECT * FROM be_read WHERE aid=?',[aid]))[0];
  return {article:result.row,statistics:stats?unpack(stats):null,refreshRequired:dirty};
}
