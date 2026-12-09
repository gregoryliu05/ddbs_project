import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mediaPath,parseRange,MediaStore,validateArticleMedia,fetchHeaders} from '../src/media.js';
import {createServer} from 'node:http';
import {writeFile,unlink} from 'node:fs/promises';
test('shared article validation requires the browser video rendition',async()=>{
  const paths:string[]=[];
  const row={aid:'1',text:'text.txt',image:['image.jpg'],video:'video.flv'};
  await assert.rejects(validateArticleMedia({stat:async path=>{paths.push(path);if(path.endsWith('.mp4'))throw new Error('Missing rendition');return {length:1,type:'FILE',replication:2};}},row),/Missing rendition/);
  assert.ok(paths.includes('/articles/article1/video.mp4'));
});
test('a response-header deadline does not abort a healthy slower body',async()=>{
  const server=createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/plain'});res.flushHeaders();setTimeout(()=>res.end('complete'),80);});
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  try{const response=await fetchHeaders(new URL(`http://127.0.0.1:${(server.address() as {port:number}).port}`),{method:'GET'},40);assert.equal(await response.text(),'complete');}
  finally{await new Promise<void>(r=>server.close(()=>r()));}
});
test('media paths reject traversal and ranges honor inclusive endpoints',()=>{
  assert.equal(mediaPath('12','text_a12.txt'),'/articles/article12/text_a12.txt');
  assert.throws(()=>mediaPath('../12','text.txt'));
  assert.throws(()=>mediaPath('12','../secret'));
  assert.deepEqual(parseRange('bytes=3-7',10),{start:3,end:7});
  assert.deepEqual(parseRange('bytes=-3',10),{start:7,end:9});
  assert.deepEqual(parseRange('bytes=4-',10),{start:4,end:9});
  assert.throws(()=>parseRange('bytes=20-',10));
  assert.throws(()=>parseRange('bytes=0-1,4-5',10));
});
test('uploads tolerate the informational response used by HDFS DataNodes',async()=>{
  const file='/tmp/ddbs-upload-regression.txt';await writeFile(file,'hello');let received='';
  const server=createServer((req,res)=>{
    const base=`http://127.0.0.1:${(server.address() as {port:number}).port}`;
    if(req.url?.includes('op=CREATE')){res.writeHead(307,{Location:base+'/upload'});res.end();}
    else if(req.url==='/upload') {res.writeContinue();req.on('data',chunk=>received+=chunk);req.on('end',()=>{res.writeHead(201,{'Content-Length':'0'});res.end();});}
    else{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({FileStatus:{length:5}}));}
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));
  try{const m=new MediaStore({url:`http://127.0.0.1:${(server.address() as {port:number}).port}`,root:'/articles',map:{}});await m.upload('/articles/article1/a.txt',file);assert.equal(received,'hello');}
  finally{await new Promise<void>(r=>server.close(()=>r()));await unlink(file);}
});
test('WebHDFS client follows only configured redirect hosts',async()=>{
  const server=createServer((req,res)=>{
    if(req.url?.includes('op=GETFILESTATUS')){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({FileStatus:{length:5,type:'FILE'}}));}
    else if(req.url?.includes('op=OPEN')){res.writeHead(307,{Location:'http://untrusted.invalid/file'});res.end();}
    else {res.writeHead(404);res.end();}
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  const port=(server.address() as {port:number}).port;
  try {
    const media=new MediaStore({url:`http://127.0.0.1:${port}`,root:'/articles',map:{}});
    assert.equal((await media.stat('/articles/article1/a.txt')).length,5);
    await assert.rejects(media.read('/articles/article1/a.txt'),/redirect/i);
  }finally {await new Promise<void>((resolve,reject)=>server.close(e=>e?reject(e):resolve()));}
});
