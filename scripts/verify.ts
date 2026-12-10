import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {config} from '../src/config.js';
import {Coordinator,unpack} from '../src/coordinator.js';
const oracle=JSON.parse(await readFile('artifacts/oracle.json','utf8'));
const c=await Coordinator.open(config());
try{
  await c.ready();
  for(const site of [0,1]){
    for(const [table,key]of [['users','userCounts'],['articles','articleCounts'],['reads','readCounts']] as const)assert.equal(Number((await c.db.rows(site,`SELECT COUNT(*) AS n FROM \`${table}\``))[0].n),oracle[key][site]);
    assert.equal(Number((await c.db.rows(site,"SELECT COUNT(*) AS n FROM users WHERE region <> ?",[site===0?'Beijing':'Hong Kong']))[0].n),0);
    assert.equal(Number((await c.db.rows(site,'SELECT COUNT(*) AS n FROM `reads` r LEFT JOIN users u ON r.uid=u.uid WHERE u.uid IS NULL'))[0].n),0);
  }
  const canonical=new Map((await c.db.rows(1,'SELECT * FROM be_read')).map(r=>[r.aid,unpack(r)]));
  for(const [aid,expected]of Object.entries(oracle.statistics) as [string,{counts:number[];users:string[][]}][]){
    const row=canonical.get(aid);assert.ok(row,`Missing Be-Read ${aid}`);
    assert.deepEqual(['readNum','commentNum','agreeNum','shareNum'].map(k=>Number(row[k])),expected.counts,`Counts ${aid}`);
    assert.deepEqual(['readUidList','commentUidList','agreeUidList','shareUidList'].map(k=>row[k]),expected.users,`User lists ${aid}`);
  }
  const a2=new Map((await c.db.rows(1,'SELECT * FROM articles')).map(r=>[r.aid,unpack(r)]));
  for(const row of await c.db.rows(0,'SELECT * FROM articles'))assert.deepEqual(unpack(row),a2.get(row.aid));
  for(const row of await c.db.rows(0,'SELECT * FROM be_read'))assert.deepEqual(unpack(row),canonical.get(row.aid));
  let periods=0;
  for(const site of [0,1])for(const row of await c.db.rows(site,'SELECT * FROM popular_rank')){
    assert.equal(row.temporalGranularity==='daily'?0:1,site);
    assert.deepEqual(unpack(row).articleAidList,oracle.rankings[row.id],row.id);periods++;
  }
  assert.equal(periods,Object.keys(oracle.rankings).length);
  const result={verifiedAt:new Date().toISOString(),users:oracle.userCounts,articles:oracle.articleCounts,reads:oracle.readCounts,articleAggregates:canonical.size,rankingWindows:periods,exactCounterAndUidListComparison:true,replicaComparison:true};
  await writeFile('artifacts/verification.json',JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result,null,2));
}finally{await c.close();}
