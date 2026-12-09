import type { PoolConnection } from 'mysql2/promise';
import type { Config } from './config.js';
import { Database, type SqlRecord } from './db.js';
import { initialize } from './schema.js';
import { AppError, fields, normalize, type Kind, type Row } from './model.js';
import { Gate } from './gate.js';
import { importDirectory } from './import.js';
import { list, detail, type Filters } from './query.js';

export interface Intent { kind: Kind; row: Row; oldSite: number }
export function unpack(row: SqlRecord): Row {
  const copy = {...row};
  for (const key of ['image','articleAidList','readUidList','commentUidList','agreeUidList','shareUidList']) if (typeof copy[key] === 'string') copy[key] = JSON.parse(copy[key]);
  return copy;
}
export async function put(db: Database, site: number, kind: Kind, rows: Row[]) {
  if (!rows.length) return;
  const cols = fields[kind];
  const values = rows.map(row=>cols.map(key=>Array.isArray(row[key]) ? JSON.stringify(row[key]) : row[key]));
  await db.pools[site].query(`INSERT INTO \`${kind}\` (${cols.map(k=>'`'+k+'`').join(',')}) VALUES ? ON DUPLICATE KEY UPDATE ${cols.filter(k=>k!=='id').map(k=>'`'+k+'`=VALUES(`'+k+'`)').join(',')}`,[values]);
}
export class Coordinator {
  readonly db: Database;
  readonly gate = new Gate();
  private lock?: PoolConnection;
  private lockName: string;
  private lockId = 0;
  private alive = true;
  constructor(readonly config: Config) { this.db = new Database(config); this.lockName = `ddbs:${config.sites[1].database}`; }
  static async open(config: Config) {
    const c = new Coordinator(config);
    try {
      c.lock = await c.db.pools[1].getConnection();
      c.lock.on('error',()=>{c.alive=false;});
      const [rows] = await c.lock.query('SELECT GET_LOCK(?,0) AS acquired, CONNECTION_ID() AS connectionId',[c.lockName]);
      const r = (rows as SqlRecord[])[0];
      if (r.acquired !== 1) throw new AppError('Another coordinator owns this database; stop it before running maintenance',409);
      c.lockId = Number(r.connectionId);
      await initialize(c.db); return c;
    } catch(e) { await c.close(); throw e; }
  }
  async owned() {
    if (!this.alive) throw new AppError('Coordinator connection lost; restart and repair',503);
    const r = await this.db.rows(1,'SELECT IS_USED_LOCK(?) AS owner',[this.lockName]);
    if (Number(r[0].owner) !== this.lockId) throw new AppError('Coordinator ownership lost; restart and repair',503);
  }
  async state() { return (await this.db.rows(1,'SELECT * FROM control WHERE id=1'))[0]; }
  async ready(allowImport = false) {
    await this.owned();
    const state = await this.state();
    if (state.intent) throw new AppError('Incomplete operation: run repair before querying or writing',503);
    const job = typeof state.job === 'string' ? JSON.parse(state.job) : state.job;
    if (!allowImport && job?.type === 'import' && job.status !== 'complete') throw new AppError('Incomplete import: resume the same dataset before querying or writing',503);
  }
  async dirty() { await this.db.execute(1,'UPDATE control SET dirty=TRUE WHERE id=1'); }
  async find(kind: Kind, key: string, value: string): Promise<{site:number;row:Row} | undefined> {
    if (!fields[kind].includes(key)) throw new AppError('Invalid lookup field');
    for (const site of kind === 'articles' ? [1] : [0,1]) {
      const rows = await this.db.rows(site,`SELECT * FROM \`${kind}\` WHERE \`${key}\`=?`,[value]);
      if (rows.length) return {site,row:unpack(rows[0])};
    }
  }
  async destination(kind: Kind, row: Row): Promise<number> {
    if (kind === 'articles') return 1;
    if (kind === 'users') return row.region === 'Beijing' ? 0 : 1;
    const u = await this.find('users','uid',String(row.uid));
    if (!u) throw new AppError('Referenced user does not exist');
    if (!await this.find('articles','aid',String(row.aid))) throw new AppError('Referenced article does not exist');
    return u.site;
  }
  async apply(intent: Intent) {
    const {kind,row,oldSite} = intent;
    const site = await this.destination(kind,row);
    if (kind === 'users' && site !== oldSite) {
      await put(this.db,site,kind,[row]);
      let last = '';
      for (;;) {
        const reads = await this.db.rows(oldSite,'SELECT * FROM `reads` WHERE uid=? AND id>? ORDER BY id LIMIT 1000',[row.uid,last]);
        if (!reads.length) break;
        await put(this.db,site,'reads',reads.map(unpack)); last = reads.at(-1)!.id;
      }
      const source = (await this.db.rows(oldSite,'SELECT COUNT(*) AS n FROM `reads` WHERE uid=?',[row.uid]))[0].n;
      const target = (await this.db.rows(site,'SELECT COUNT(*) AS n FROM `reads` WHERE uid=?',[row.uid]))[0].n;
      if (Number(target) < Number(source)) throw new AppError('Read migration validation failed',503);
      await this.db.execute(oldSite,'DELETE FROM `reads` WHERE uid=?',[String(row.uid)]);
      await this.db.execute(oldSite,'DELETE FROM users WHERE id=?',[String(row.id)]);
    } else {
      await put(this.db,site,kind,[row]);
      if (kind === 'articles') {
        if (row.category === 'science') await put(this.db,0,kind,[row]);
        else {
          await this.db.execute(0,'DELETE FROM articles WHERE aid=?',[String(row.aid)]);
          await this.db.execute(0,'DELETE FROM be_read WHERE aid=?',[String(row.aid)]);
        }
      } else if (kind === 'reads' && site !== oldSite) await this.db.execute(oldSite,'DELETE FROM `reads` WHERE id=?',[String(row.id)]);
    }
  }
  async mutate(kind: Kind, input: Record<string,unknown>, id?: string) {
    return this.gate.write(async()=>{
      await this.ready();
      const existing = id ? await this.find(kind,'id',id) : undefined;
      if (id && !existing) throw new AppError('Record not found',404);
      if (id && input.id !== undefined && input.id !== id) throw new AppError('Primary identifiers cannot be changed');
      const row = normalize(kind,{...(existing?.row || {}),...input});
      for (const key of ['id',...(kind === 'users' ? ['uid'] : kind === 'articles' ? ['aid'] : [])]) {
        if (existing && row[key] !== existing.row[key]) throw new AppError(`Primary identifier ${key} cannot change`);
        if (!existing && await this.find(kind,key,String(row[key]))) throw new AppError(`${key} already exists`,409);
      }
      const site = await this.destination(kind,row);
      await this.dirty();
      await this.db.execute(1,"UPDATE control SET job=IF(job IS NULL,NULL,JSON_SET(job,'$.mutated',TRUE)) WHERE id=1");
      const intent: Intent = {kind,row,oldSite:existing?.site ?? site};
      await this.db.execute(1,'UPDATE control SET intent=? WHERE id=1',[JSON.stringify(intent)]);
      await this.apply(intent);
      await this.db.execute(1,'UPDATE control SET intent=NULL WHERE id=1');
      return row;
    });
  }
  insert(kind:Kind,row:Record<string,unknown>) { return this.mutate(kind,row); }
  update(kind:Kind,id:string,patch:Record<string,unknown>) { return this.mutate(kind,patch,id); }
  repair() { return this.gate.write(async()=>{
    await this.owned(); const state = await this.state();
    if (state.intent) {
      const intent = typeof state.intent === 'string' ? JSON.parse(state.intent) : state.intent;
      await this.apply(intent); await this.db.execute(1,'UPDATE control SET intent=NULL,dirty=TRUE WHERE id=1');
    }
    // Reconcile science copies without retaining the complete dataset in memory.
    await this.db.execute(0,"DELETE a FROM articles a WHERE a.category <> 'science'");
    let last = '';
    const valid = new Set<string>();
    for (;;) {
      const rows = await this.db.rows(1,"SELECT * FROM articles WHERE category='science' AND aid>? ORDER BY aid LIMIT 1000",[last]);
      if (!rows.length) break;
      await put(this.db,0,'articles',rows.map(unpack));
      rows.forEach(r=>valid.add(r.aid)); last = rows.at(-1)!.aid;
    }
    const replicas = await this.db.rows(0,'SELECT aid FROM articles');
    for (const {aid} of replicas) if (!valid.has(aid)) await this.db.execute(0,'DELETE FROM articles WHERE aid=?',[aid]);
    return {repaired:true};
  }); }
  importDirectory(path:string) { return this.gate.write(async()=>{await this.ready(true);return importDirectory(this,path);}); }
  list(kind:Kind,filters:Filters) { return this.gate.read(async()=>{await this.ready();return list(this,kind,filters);}); }
  detail(aid:string) { return this.gate.read(async()=>{await this.ready();return detail(this,aid);}); }
  async status() {
    const started = Date.now();
    const sites = await Promise.all([0,1].map(async site=>{
      try {
        const [tables,counters] = await Promise.all([
          this.db.rows(site,'SELECT table_name AS name,table_rows AS estimatedRows,data_length+index_length AS bytes FROM information_schema.tables WHERE table_schema=?',[this.config.sites[site].database]),
          this.db.rows(site,"SHOW GLOBAL STATUS WHERE Variable_name IN ('Threads_connected','Threads_running','Questions','Queries','Uptime')"),
        ]);
        const counts:Record<string,number> = {};
        for (const name of ['users','articles','reads','be_read','popular_rank']) counts[name] = Number((await this.db.rows(site,`SELECT COUNT(*) AS n FROM \`${name}\``))[0].n);
        return {site:site+1,online:true,host:this.config.sites[site].host,port:this.config.sites[site].port,database:this.config.sites[site].database,tables,counts,counters:Object.fromEntries(counters.map(r=>[r.Variable_name,Number(r.Value)]))};
      } catch { return {site:site+1,online:false,error:'Database unavailable'}; }
    }));
    let state:SqlRecord | undefined;
    try { state = await this.state(); } catch { /* Monitoring must still report the reachable site. */ }
    return {sites,analytics:state ? {dirty:Boolean(state.dirty),generation:state.generation,repairRequired:Boolean(state.intent),job:state.job} : null,elapsedMs:Date.now()-started};
  }
  async close() {
    if (this.lock) { try { await this.lock.query('SELECT RELEASE_LOCK(?)',[this.lockName]); } catch {} this.lock.release(); this.lock=undefined; }
    await this.db.close();
  }
}
