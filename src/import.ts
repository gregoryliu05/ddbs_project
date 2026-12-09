import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { AppError, normalize, type Kind, type Row } from './model.js';
import { put, type Coordinator } from './coordinator.js';
const filenames:Record<Kind,string> = {users:'user.dat',articles:'article.dat',reads:'read.dat'};

export async function importDirectory(c:Coordinator,dir:string) {
  const started=Date.now();
  const hash = createHash('sha256');
  for (const file of Object.values(filenames)) for await (const chunk of createReadStream(join(dir,file))) hash.update(chunk);
  const fingerprint = hash.digest('hex');
  const state = await c.state();
  const previous = typeof state.job === 'string' ? JSON.parse(state.job) : state.job;
  if (previous?.mutated) throw new AppError('Dataset modified after import; use a fresh database for another import');
  if (previous?.fingerprint && previous.fingerprint !== fingerprint) throw new AppError('Different dataset: import into a fresh database');
  if (!previous?.fingerprint) for (const site of [0,1]) for (const kind of ['users','articles','reads']) {
    if (Number((await c.db.rows(site,`SELECT COUNT(*) AS n FROM \`${kind}\``))[0].n)) throw new AppError('Import requires empty tables or the same import manifest');
  }
  const counts:Record<string,number> = {};
  const regions = new Map<string,number>();
  const articles = new Set<string>();
  const job = {type:'import',fingerprint,counts,status:'running',startedAt:new Date(started).toISOString(),endedAt:null as string|null,elapsedSeconds:0};
  await c.dirty();
  const save = ()=>c.db.execute(1,'UPDATE control SET job=? WHERE id=1',[JSON.stringify(job)]);
  await save();
  try {
    for (const kind of ['users','articles','reads'] as Kind[]) {
      const seenIds = new Set<string>(), seenKeys = new Set<string>();
      const batches:[Row[],Row[]] = [[],[]]; counts[kind]=0;
      const flush=async()=>{for(const site of [0,1]) {await put(c.db,site,kind,batches[site]);batches[site]=[];}await save();};
      const stream = createReadStream(join(dir,filenames[kind]),{encoding:'utf8'});
      const lines = createInterface({input:stream,crlfDelay:Infinity});
      let line = 0;
      try {
        for await (const text of lines) {
          line++; if (!text.trim()) continue;
          let row:Row;
          try {row=normalize(kind,JSON.parse(text));} catch(e) {throw new AppError(`${filenames[kind]}:${line}: ${(e as Error).message}`);}
          const id=String(row.id),key=String(kind==='users'?row.uid:kind==='articles'?row.aid:row.id);
          if (seenIds.has(id)||seenKeys.has(key)) throw new AppError(`${filenames[kind]}:${line}: duplicate identifier`);
          seenIds.add(id);seenKeys.add(key);
          if(kind==='users') {const site=row.region==='Beijing'?0:1;regions.set(String(row.uid),site);batches[site].push(row);}
          else if(kind==='articles') {articles.add(String(row.aid));batches[1].push(row);if(row.category==='science')batches[0].push(row);}
          else {const site=regions.get(String(row.uid));if(site===undefined||!articles.has(String(row.aid)))throw new AppError(`${filenames[kind]}:${line}: invalid user/article reference`);batches[site].push(row);}
          counts[kind]++; if(counts[kind]%1000===0)await flush();
        }
        await flush();
      } finally {lines.close();stream.destroy();}
    }
    job.status='complete';job.endedAt=new Date().toISOString();job.elapsedSeconds=(Date.now()-started)/1000;await save();return job;
  } catch(e) {job.status='failed';job.endedAt=new Date().toISOString();job.elapsedSeconds=(Date.now()-started)/1000;await save();throw e;}
}
