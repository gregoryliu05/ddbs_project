import { test } from 'node:test';
import assert from 'node:assert/strict';
import { config } from '../src/config.js';
import { Coordinator } from '../src/coordinator.js';
import { fixture, user, article, read } from './fixtures.js';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('two-site placement, reads, mutation and interrupted-operation recovery', {skip:!process.env.INTEGRATION}, async t => {
  const conf = config();
  assert.match(String(conf.sites[0].database), /_test$/, 'Integration checks require a dedicated _test database');
  const c = await Coordinator.open(conf,async()=>{});
  const dir = await mkdtemp(join(tmpdir(),'ddbs-fixture-'));
  try {
    for (const site of [0,1]) {
      for (const table of ['reads','users','articles','be_read','popular_rank']) await c.db.execute(site,`DELETE FROM \`${table}\``);
      await c.db.execute(site,'UPDATE control SET intent=NULL, dirty=TRUE, generation=NULL, job=NULL WHERE id=1');
    }
    for (const [kind,file] of [['users','user.dat'],['articles','article.dat'],['reads','read.dat']] as const) await writeFile(join(dir,file),fixture[kind].map(x=>JSON.stringify(x)).join('\n'));
    await t.test('imports each partition and replica exactly once and can resume',async()=>{
      const job=await c.importDirectory(dir);assert.ok(job.elapsedSeconds>=0);assert.ok(job.endedAt);await c.importDirectory(dir);
      assert.equal((await c.db.rows(0,'SELECT * FROM users')).length,2);
      assert.equal((await c.db.rows(1,'SELECT * FROM users')).length,1);
      assert.equal((await c.db.rows(0,'SELECT * FROM articles')).length,4);
      assert.equal((await c.db.rows(1,'SELECT * FROM articles')).length,7);
      assert.equal((await c.list('articles',{})).total,7);
      assert.equal((await c.list('reads',{})).total,9);
    });
    await t.test('reads can join remote technology details without duplicate articles',async()=>{
      const result = await c.list('reads',{uid:'1',aid:'2'});
      assert.equal(result.total,2); assert.equal(result.rows[0].articleTitle,'Article 2');
      assert.deepEqual(result.sites,[1,2]);
      assert.equal((await c.list('users',{region:'HongKong'})).total,1);
      const original=c.db.rows.bind(c.db),contacted:number[]=[];
      c.db.rows=async(...args:Parameters<typeof original>)=>{contacted.push(args[0]);return original(...args);};
      try{await c.list('reads',{uid:'2'});assert.ok(contacted.every(site=>site===1));}finally{c.db.rows=original;}
    });
    await t.test('rejects invalid references and duplicate logical IDs',async()=>{
      await assert.rejects(c.insert('reads',read(50,99,2)),/user/i);
      await assert.rejects(c.insert('users',{...user(4),uid:'1'}),/exists/i);
    });
    await t.test('science writes replicate and category changes remove obsolete replicas',async()=>{
      await c.insert('articles',article(8,'science'));
      await c.update('articles','a8',{title:'Updated'});
      assert.equal((await c.db.rows(0,"SELECT title FROM articles WHERE aid='8'"))[0].title,'Updated');
      await c.update('articles','a8',{category:'technology'});
      assert.equal((await c.db.rows(0,"SELECT * FROM articles WHERE aid='8'")).length,0);
    });
    await t.test('moving a user moves all dependent reads; read reference changes reroute',async()=>{
      await c.update('users','u1',{region:'Hong Kong'});
      assert.equal((await c.db.rows(0,"SELECT * FROM `reads` WHERE uid='1'")).length,0);
      assert.equal((await c.db.rows(1,"SELECT * FROM `reads` WHERE uid='1'")).length,4);
      await c.update('reads','r1',{uid:'3'});
      assert.equal((await c.db.rows(0,"SELECT uid FROM `reads` WHERE id='r1'"))[0].uid,'3');
      assert.equal((await c.list('reads',{})).total,9);
    });
    await t.test('only one coordinator can own the databases',async()=>{
      await assert.rejects(Coordinator.open(conf),/coordinator/i);
    });
    await t.test('an incomplete intent blocks reads until idempotent repair',async()=>{
      const row = {...article(9),timestamp:1506328859000,image:['image_a9_0.jpg']};
      await c.db.execute(1,'UPDATE control SET intent=? WHERE id=1',[JSON.stringify({kind:'articles',row,oldSite:1})]);
      await assert.rejects(c.list('articles',{}),/repair/i);
      await c.repair(); await c.repair();
      assert.equal((await c.db.rows(0,"SELECT * FROM articles WHERE aid='9'")).length,1);
    });
    await t.test('failed imports cannot be queried as a complete dataset',async()=>{
      await c.db.execute(1,'UPDATE control SET job=? WHERE id=1',[JSON.stringify({type:'import',status:'failed',fingerprint:'test'})]);
      await assert.rejects(c.list('users',{}),/import/i);
      await c.db.execute(1,'UPDATE control SET job=NULL WHERE id=1');
    });
    await t.test('identifiers differing by case remain distinct across storage and lookups',async()=>{
      await c.insert('reads',{...read(100,3,2),id:'CaseRead'});
      await c.insert('reads',{...read(101,3,2),id:'caseread'});
      assert.equal((await c.list('reads',{id:'CaseRead'})).total,1);
      assert.equal((await c.list('reads',{id:'caseread'})).total,1);
    });
    await t.test('monitoring caches expensive counts and marks unavailable totals as unknown',async()=>{
      const original=c.db.rows.bind(c.db);let counts=0;
      c.db.rows=async(...args:Parameters<typeof original>)=>{if(args[1].startsWith('SELECT COUNT(*)'))counts++;return original(...args);};
      const first=await c.status(),second=await c.status();
      assert.ok(counts<=10);assert.ok(second.logicalTotals);assert.ok(first.sites.every(s=>s.online));
      c.db.rows=async(...args:Parameters<typeof original>)=>{if(args[0]===0)throw new Error('site offline');return original(...args);};
      try{const unavailable=await c.status();assert.equal(unavailable.sites[0].online,false);assert.equal(unavailable.sites[0].counts,undefined);assert.equal(unavailable.logicalTotals,null);}finally{c.db.rows=original;}
    });
    await t.test('losing one ownership session cannot permit replacement during an in-flight owner',async()=>{
      const internal=c as unknown as {locks?:import('mysql2/promise').PoolConnection[];lock?:import('mysql2/promise').PoolConnection};
      (internal.locks?.[1]??internal.lock)!.destroy();
      let replacement:Coordinator|undefined;
      try{replacement=await Coordinator.open(conf);assert.fail('Replacement must not acquire while the other site is still owned');}
      catch(e){assert.match((e as Error).message,/coordinator/i);}
      finally{await replacement?.close();}
      await assert.rejects(c.insert('users',user(80)),/lost|closed|connection|repair/i);
    });
  } finally { await c.close(); await rm(dir,{recursive:true,force:true}); }
});
