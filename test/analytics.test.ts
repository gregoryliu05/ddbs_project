import {test} from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.js';
import {Coordinator} from '../src/coordinator.js';
import {fixture} from './fixtures.js';
import {rebuild,rankings} from '../src/analytics.js';
import {put} from '../src/coordinator.js';
import {normalize,periodStart} from '../src/model.js';

test('global aggregates, distinct readers, historical windows, and dirty generation', {skip:!process.env.INTEGRATION},async()=>{
  const conf=config();assert.match(String(conf.sites[0].database),/_test$/);
  const c=await Coordinator.open(conf);
  try {
    for(const site of [0,1]){
      for(const table of ['reads','users','articles','be_read','popular_rank'])await c.db.execute(site,`DELETE FROM \`${table}\``);
      await c.db.execute(site,'UPDATE control SET dirty=TRUE,generation=NULL,intent=NULL,job=NULL WHERE id=1');
    }
    for(const u of fixture.users)await put(c.db,u.region==='Beijing'?0:1,'users',[normalize('users',u)]);
    for(const a of fixture.articles){await put(c.db,1,'articles',[normalize('articles',a)]);if(a.category==='science')await put(c.db,0,'articles',[normalize('articles',a)]);}
    for(const r of fixture.reads)await put(c.db,r.uid==='2'?1:0,'reads',[normalize('reads',r)]);
    await c.reloadDirectory();
    await assert.rejects(rankings(c,'daily',periodStart(Number(fixture.reads[0].timestamp),'daily')),/refresh/i);
    await rebuild(c);
    const stats=(await c.db.rows(1,"SELECT * FROM be_read WHERE aid='2'"))[0];
    assert.equal(stats.readNum,3);assert.deepEqual(stats.readUidList,['1','2']);
    assert.equal(stats.commentNum,3);assert.deepEqual(stats.commentUidList,['1','2']);
    assert.equal((await c.db.rows(1,"SELECT readNum FROM be_read WHERE aid='7'"))[0].readNum,0);
    assert.equal((await c.db.rows(0,'SELECT COUNT(*) AS n FROM be_read'))[0].n,4);
    for(const g of ['daily','weekly','monthly'] as const){
      const start=periodStart(Number(fixture.reads[0].timestamp),g);
      const result=await rankings(c,g,start);
      // Independent fixture oracle, including month/week separation and numeric ties.
      const counts=new Map<string,number>();
      for(const r of fixture.reads)if(periodStart(Number(r.timestamp),g)===start)counts.set(r.aid,(counts.get(r.aid)??0)+1);
      const expected=[...counts].sort((a,b)=>b[1]-a[1]||Number(a[0])-Number(b[0])).slice(0,5).map(x=>x[0]);
      assert.deepEqual(result.articles.map(a=>a.aid),expected);
      assert.equal(result.articles[0].readNum,3);assert.equal(result.articles[0].title,'Article 2');
      assert.equal(result.site,g==='daily'?1:2);
    }
    const a=(await c.db.rows(0,"SELECT * FROM be_read WHERE aid='1'"))[0];
    const b=(await c.db.rows(1,"SELECT * FROM be_read WHERE aid='1'"))[0];assert.deepEqual(a,b);
    await c.update('reads','r1',{agreeOrNot:0});
    await assert.rejects(rankings(c,'monthly',periodStart(Number(fixture.reads[0].timestamp),'monthly')),/refresh/i);
    await rebuild(c);
    await c.db.execute(0,"UPDATE control SET generation='interrupted' WHERE id=1");
    await assert.rejects(rankings(c,'daily',periodStart(Number(fixture.reads[0].timestamp),'daily')),/generation|refresh/i);
    await rebuild(c);
    await c.insert('reads',{...fixture.reads[0],id:'rEpoch',timestamp:'0'});
    await c.insert('reads',{...fixture.reads[0],id:'rFuture',timestamp:String(Date.parse('2026-12-31T12:00:00Z'))});
    let calls=0;const original=c.db.rows.bind(c.db);
    c.db.rows=async(...args:Parameters<typeof original>)=>{if(++calls>500)throw new Error('Rebuild must group only occupied windows');return original(...args);};
    await rebuild(c);
    assert.ok(calls<500);
    assert.equal((await rankings(c,'weekly',0)).articles.length,1);
  } finally {await c.close();}
});
