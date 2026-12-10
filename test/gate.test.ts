import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Gate} from '../src/gate.js';
test('readers run together, queued writers drain readers and prevent starvation',async()=>{
  const gate=new Gate(),events:string[]=[];let finish!:()=>void;
  const held=new Promise<void>(r=>finish=r);
  const r1=gate.read(async()=>{events.push('r1');await held;});
  const r2=gate.read(async()=>{events.push('r2');await held;});
  const w=gate.write(async()=>{events.push('w');});
  const r3=gate.read(async()=>{events.push('r3');});
  assert.deepEqual(events,['r1','r2']);finish();await Promise.all([r1,r2,w,r3]);
  assert.deepEqual(events,['r1','r2','w','r3']);
  await assert.rejects(gate.write(async()=>{throw new Error('failed');}));
  assert.equal(await gate.read(async()=>42),42);
});
