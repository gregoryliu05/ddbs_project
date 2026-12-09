import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApp} from '../src/server.js';
import {Coordinator} from '../src/coordinator.js';
import {config} from '../src/config.js';
import {kindOf} from '../src/model.js';
test('table names cannot resolve inherited object properties',()=>{
  for(const name of ['__proto__','constructor','toString','reads;DROP TABLE users'])assert.throws(()=>kindOf(name));
});
test('HTTP validation and database dashboard routes', {skip:!process.env.INTEGRATION},async()=>{
  const conf=config();assert.match(String(conf.sites[0].database),/_test$/);
  const c=await Coordinator.open(conf);
  const server=createApp(c).listen(0,'127.0.0.1');
  await new Promise<void>(r=>server.once('listening',r));
  const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
  try{
    assert.equal((await fetch(base+'/api/status')).status,200);
    assert.equal((await fetch(base+'/api/tables/articles?limit=2')).status,200);
    assert.equal((await fetch(base+'/api/tables/__proto__')).status,400);
    assert.equal((await fetch(base+'/api/tables/users?limit=-1')).status,400);
    assert.equal((await fetch(base+'/api/tables/users?category=science')).status,400);
    assert.equal((await fetch(base+'/api/rankings?granularity=hourly')).status,400);
    assert.equal((await fetch(base+'/api/tables/users',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).status,400);
    assert.equal((await fetch(base+'/api/tables/users',{method:'POST',headers:{'Content-Type':'application/json',Origin:'https://evil.invalid'},body:'{}'})).status,403);
    assert.equal((await fetch(base+'/missing')).status,404);
  }finally{await new Promise<void>((r,j)=>server.close(e=>e?j(e):r()));await c.close();}
});
