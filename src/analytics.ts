import {randomUUID} from 'node:crypto';
import type {Coordinator} from './coordinator.js';
import {unpack} from './coordinator.js';
import {AppError,numericIdCompare,periodStart,type Granularity} from './model.js';
import type {SqlRecord} from './db.js';

export async function assertFresh(c:Coordinator) {
  const states=await Promise.all([0,1].map(site=>c.db.rows(site,'SELECT dirty,generation FROM control WHERE id=1')));
  if(states[1][0].dirty||!states[1][0].generation)throw new AppError('Statistics require refresh; run rebuild',409);
  if(states[0][0].generation!==states[1][0].generation)throw new AppError('Analytics generation mismatch; run rebuild to refresh',409);
}
function nextPeriod(start:number,g:Granularity) {
  if(g==='daily')return start+86400000;
  if(g==='weekly')return start+7*86400000;
  const date=new Date(start);date.setUTCMonth(date.getUTCMonth()+1);return date.getTime();
}
async function insertDerived(c:Coordinator,site:number,table:string,cols:string[],rows:unknown[][]) {
  if(rows.length)await c.db.write(site,`INSERT INTO \`${table}\` (${cols.map(x=>'`'+x+'`').join(',')}) VALUES ?`,[rows]);
}
export async function rebuild(c:Coordinator) {
  return c.gate.write(async()=>{
    await c.ready();await c.dirty();
    const generation=randomUUID(), timestamp=Date.now();
    const prior=await c.state();
    const importJob=typeof prior.job==='string'?JSON.parse(prior.job):prior.job;
    // Preserve import identity separately inside job metadata for resumable imports.
    const job={type:'rebuild',status:'running',startedAt:new Date().toISOString(),generation,fingerprint:importJob?.fingerprint,counts:importJob?.counts,mutated:importJob?.mutated};
    const save=()=>c.db.execute(1,'UPDATE control SET job=? WHERE id=1',[JSON.stringify(job)]);
    await save();
    try {
      for(const site of [0,1])for(const table of ['be_read','popular_rank']){
        await c.db.execute(site,`DROP TABLE IF EXISTS ${table}_stage`);
        await c.db.execute(site,`CREATE TABLE ${table}_stage LIKE ${table}`);
      }
      let last='';let articleCount=0;
      for(;;){
        const articles=await c.db.rows(1,'SELECT aid,category FROM articles WHERE aid>? ORDER BY aid LIMIT 200',[last]);
        if(!articles.length)break;
        const ids=articles.map(a=>a.aid);
        const grouped=(await Promise.all([0,1].map(site=>c.db.rows(site,'SELECT aid,uid,COUNT(*) AS n,SUM(agreeOrNot) AS agrees,SUM(commentOrNot) AS comments,SUM(shareOrNot) AS shares FROM `reads` WHERE aid IN (?) GROUP BY aid,uid',[ids])))).flat();
        const byArticle=new Map<string,SqlRecord[]>();
        for(const row of grouped){const a=byArticle.get(row.aid)??[];a.push(row);byArticle.set(row.aid,a);}
        const rows=articles.map(a=>{
          const totals=[0,0,0,0],sets=Array.from({length:4},()=>new Set<string>());
          for(const r of byArticle.get(a.aid)??[]){
            [r.n,r.comments,r.agrees,r.shares].forEach((n,i)=>{totals[i]+=Number(n);if(Number(n)>0)sets[i].add(r.uid);});
          }
          return [`b${a.aid}`,timestamp,a.aid,...totals.flatMap((n,i)=>[n,JSON.stringify([...sets[i]].sort(numericIdCompare))])];
        });
        const cols=['id','timestamp','aid','readNum','readUidList','commentNum','commentUidList','agreeNum','agreeUidList','shareNum','shareUidList'];
        await insertDerived(c,1,'be_read_stage',cols,rows);
        await insertDerived(c,0,'be_read_stage',cols,rows.filter((_,i)=>articles[i].category==='science'));
        articleCount+=articles.length;last=articles.at(-1)!.aid;
      }
      let periods=0;
      for(const g of ['daily','weekly','monthly'] as Granularity[]){
        const expression=g==='daily'?'FLOOR(timestamp/86400000)*86400000':g==='weekly'?'FLOOR((timestamp+259200000)/604800000)*604800000-259200000':"TIMESTAMPDIFF(SECOND,'1970-01-01',DATE_FORMAT(TIMESTAMPADD(SECOND,FLOOR(timestamp/1000),'1970-01-01'),'%Y-%m-01'))*1000";
        const occupied=new Set<number>();
        for(const site of [0,1])for(const r of await c.db.rows(site,`SELECT DISTINCT ${expression} AS start FROM \`reads\``))occupied.add(Number(r.start));
        for(const start of [...occupied].sort((a,b)=>a-b)){
          const counts=new Map<string,number>();
          for(const site of [0,1])for(const r of await c.db.rows(site,'SELECT aid,COUNT(*) AS n FROM `reads` WHERE timestamp>=? AND timestamp<? GROUP BY aid',[start,nextPeriod(start,g)]))counts.set(r.aid,(counts.get(r.aid)??0)+Number(r.n));
          const top=[...counts].sort((a,b)=>b[1]-a[1]||numericIdCompare(a[0],b[0])).slice(0,5).map(x=>x[0]);
          if(top.length){await insertDerived(c,g==='daily'?0:1,'popular_rank_stage',['id','timestamp','temporalGranularity','articleAidList'],[[`${g}-${start}`,start,g,JSON.stringify(top)]]);periods++;}
        }
      }
      // Atomic within each site; the dirty global state hides cross-site publication.
      for(const site of [0,1])await c.db.transaction(site,async conn=>{
        for(const table of ['be_read','popular_rank']){
          await conn.query(`DELETE FROM ${table}`);
          await conn.query(`INSERT INTO ${table} SELECT * FROM ${table}_stage`);
        }
        await conn.execute('UPDATE control SET generation=? WHERE id=1',[generation]);
      });
      job.status='complete';await save();
      await c.db.execute(1,'UPDATE control SET dirty=FALSE WHERE id=1');
      return {generation,articles:articleCount,periods};
    }catch(e){job.status='failed';await save();throw e;}
  });
}
export async function rankings(c:Coordinator,g:Granularity,period?:number) {
  return c.gate.read(async()=>{
    await c.ready();await assertFresh(c);
    const site=g==='daily'?0:1;
    const rows=await c.db.rows(site,`SELECT * FROM popular_rank WHERE temporalGranularity=?${period===undefined?'':' AND timestamp=?'} ORDER BY timestamp DESC LIMIT 1`,period===undefined?[g]:[g,periodStart(period,g)]);
    if(!rows.length)return {site:site+1,ranking:null,articles:[] as SqlRecord[]};
    const row=unpack(rows[0]),ids=row.articleAidList as string[];
    const details=await c.db.rows(1,'SELECT a.*,b.readNum,b.readUidList,b.commentNum,b.commentUidList,b.agreeNum,b.agreeUidList,b.shareNum,b.shareUidList FROM articles a JOIN be_read b ON a.aid=b.aid WHERE a.aid IN (?)',[ids]);
    const mapped=new Map(details.map(d=>[d.aid,unpack(d)]));
    if(ids.some(id=>!mapped.has(id)))throw new AppError('Ranking details incomplete; run rebuild',503);
    return {site:site+1,ranking:row,articles:ids.map(id=>mapped.get(id)!)};
  });
}
