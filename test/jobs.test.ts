import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runBounded,publishFile,retryNetwork} from '../src/jobs.js';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
test('bounded media jobs cannot lose an early or late rejection',async()=>{
  async function* items(){for(const i of [1,2,3]){await new Promise(r=>setImmediate(r));yield i;}}
  for(const failAt of [1,3])await assert.rejects(runBounded(items(),async i=>{if(i===failAt)throw new Error('missing asset');},4),/missing asset/);
  let active=0,max=0;
  await runBounded(items(),async()=>{active++;max=Math.max(max,active);await new Promise(r=>setImmediate(r));active--;},2);
  assert.ok(max<=2);
});
test('interrupted conversion never publishes partial output',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'ddbs-conversion-')),file=join(dir,'video.mp4');
  try{
    await assert.rejects(publishFile(file,async tmp=>{await writeFile(tmp,'partial');throw new Error('ffmpeg failed');}),/failed/);
    await assert.rejects(readFile(file));
    await publishFile(file,tmp=>writeFile(tmp,'complete'));assert.equal(await readFile(file,'utf8'),'complete');
  }finally{await rm(dir,{recursive:true,force:true});}
});
test('transient connection failures retry but checksum failures do not',async()=>{
  let tries=0;
  assert.equal(await retryNetwork(async()=>{if(++tries<3)throw new TypeError('fetch failed');return 'ok';},0),'ok');assert.equal(tries,3);
  tries=0;await assert.rejects(retryNetwork(async()=>{tries++;throw new Error('Checksum mismatch');},0),/Checksum/);assert.equal(tries,1);
});
