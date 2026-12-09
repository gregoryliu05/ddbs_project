import {config} from '../src/config.js';
import {Coordinator} from '../src/coordinator.js';
import {mkdir,writeFile} from 'node:fs/promises';
import {platform,arch,cpus,totalmem} from 'node:os';
const c=await Coordinator.open(config());
const measure=async(fn:()=>Promise<unknown>,runs=10)=>{await fn();const values:number[]=[];for(let i=0;i<runs;i++){const start=performance.now();await fn();values.push(performance.now()-start);}const sorted=[...values].sort((a,b)=>a-b);return {samplesMs:values,medianMs:sorted[Math.floor(sorted.length/2)],p95Ms:sorted[Math.ceil(sorted.length*.95)-1]};};
try{
  await c.ready();
  const status=await c.status();
  const sample=(await c.db.rows(0,'SELECT uid FROM users ORDER BY uid LIMIT 1'))[0];
  if(!sample)throw new Error('Load data before benchmarking');
  const uid=sample.uid;
  const indexed='SELECT id,aid,timestamp FROM `reads` WHERE uid=? ORDER BY timestamp DESC,id DESC LIMIT 25';
  const scan='SELECT id,aid,timestamp FROM `reads` IGNORE INDEX (uid) WHERE uid=? ORDER BY timestamp DESC,id DESC LIMIT 25';
  const results:Record<string,unknown>={at:new Date().toISOString(),environment:{node:process.version,platform:platform(),arch:arch(),cpu:cpus()[0]?.model,memoryBytes:totalmem(),mysql:(await c.db.rows(0,'SELECT VERSION() AS version'))[0].version},status,queryParameters:{uid,limit:25,cache:'one warm-up per workload; subsequent samples warm; no cache flush'},indexed:await measure(()=>c.db.rows(0,indexed,[uid])),scan:await measure(()=>c.db.rows(0,scan,[uid])),indexedPlan:await c.db.rows(0,'EXPLAIN '+indexed,[uid]),scanPlan:await c.db.rows(0,'EXPLAIN '+scan,[uid]),localized:await measure(()=>c.db.rows(0,'SELECT COUNT(*) AS n FROM `reads` WHERE uid=?',[uid])),bothSites:await measure(()=>Promise.all([0,1].map(site=>c.db.rows(site,'SELECT COUNT(*) AS n FROM `reads` WHERE uid=?',[uid]))))};
  const conn=await c.db.pools[0].getConnection();
  try{
    await conn.query('CREATE TEMPORARY TABLE bench_reads LIKE `reads`');
    const [rows]=await conn.query('SELECT * FROM `reads` ORDER BY id LIMIT 1000');
    const data=rows as Record<string,unknown>[];
    const cols=Object.keys(data[0]),values=data.map(row=>cols.map(key=>row[key]));
    const sql=`INSERT INTO bench_reads (${cols.map(k=>'`'+k+'`').join(',')}) VALUES ?`;
    results.loadSubsetRows=data.length;
    results.rowAtATime=await measure(async()=>{await conn.query('TRUNCATE bench_reads');await conn.beginTransaction();for(const row of values)await conn.query(sql,[[row]]);await conn.commit();},3);
    results.batched=await measure(async()=>{await conn.query('TRUNCATE bench_reads');await conn.beginTransaction();await conn.query(sql,[values]);await conn.commit();},3);
  }finally{conn.release();}
  await mkdir('artifacts',{recursive:true});await writeFile('artifacts/benchmark.json',JSON.stringify(results,null,2)+'\n');
  console.log(JSON.stringify(results,null,2));
}finally{await c.close();}
