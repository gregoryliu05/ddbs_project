import express from 'express';
import type {Request,Response,NextFunction} from 'express';
import {resolve,extname} from 'node:path';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import type {Coordinator} from './coordinator.js';
import {AppError,granularityOf,integer,kindOf,normalize} from './model.js';
import {rankings,rebuild} from './analytics.js';
import {MediaStore,mediaPath,parseRange} from './media.js';
export function createApp(c:Coordinator){
  const app=express(),media=new MediaStore({url:c.config.hdfsUrl,root:c.config.hdfsRoot,map:c.config.hdfsMap});
  app.disable('x-powered-by');
  let operation:Record<string,unknown>|null=null;
  const metrics={requests:0,errors:0,totalMs:0};
  app.use((req,res,next)=>{
    const start=performance.now();res.on('finish',()=>{metrics.requests++;metrics.totalMs+=performance.now()-start;if(res.statusCode>=400)metrics.errors++;});
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'self'; img-src 'self'; media-src 'self'; style-src 'self'; script-src 'self'; frame-ancestors 'none'");
    if(!['GET','HEAD'].includes(req.method)){
      const origin=req.headers.origin;
      if(origin&&new URL(origin).host!==req.headers.host){res.status(403).json({error:'Cross-origin writes are not allowed'});return;}
      if(!req.is('application/json')){res.status(415).json({error:'Use application/json'});return;}
    }
    next();
  });
  app.use(express.json({limit:'64kb'}));
  const filters=(req:Request)=>Object.fromEntries(Object.entries(req.query).map(([key,value])=>{if(typeof value!=='string')throw new AppError('Filters must be single text values');return [key,value];}));
  app.get('/api/status',async(_req,res)=>res.json({...await c.status(),hdfs:await media.status(),operation,requests:{...metrics,meanMs:metrics.requests?metrics.totalMs/metrics.requests:0}}));
  app.get('/api/tables/:kind',async(req,res)=>res.json(await c.list(kindOf(String(req.params.kind)),filters(req))));
  app.get('/api/articles/:aid',async(req,res)=>res.json(await c.detail(String(req.params.aid))));
  app.get('/api/rankings',async(req,res)=>{const f=filters(req);res.json(await rankings(c,granularityOf(f.granularity||'daily'),f.period?integer(f.period,'period'):undefined));});
  app.post('/api/tables/:kind',async(req,res)=>{
    const kind=kindOf(String(req.params.kind));
    const row=normalize(kind,req.body);
    if(kind==='articles')for(const file of [row.text,...row.image as string[],row.video].filter(Boolean))await media.stat(mediaPath(String(row.aid),String(file)));
    res.status(201).json(await c.insert(kind,row));
  });
  app.patch('/api/tables/:kind/:id',async(req,res)=>{
    const kind=kindOf(String(req.params.kind));
    if(kind==='articles'&&['text','image','video'].some(key=>key in req.body)){
      const found=await c.find(kind,'id',String(req.params.id));if(!found)throw new AppError('Article not found',404);
      const row=normalize(kind,{...found.row,...req.body});
      for(const file of [row.text,...row.image as string[],row.video].filter(Boolean))await media.stat(mediaPath(String(row.aid),String(file)));
    }
    res.json(await c.update(kind,String(req.params.id),req.body));
  });
  app.post('/api/operations/:action',(req,res)=>{
    const action=String(req.params.action);
    if(!['rebuild','repair'].includes(action))throw new AppError('Unknown operation');
    if(operation?.status==='running')throw new AppError('An operation is already running',409);
    operation={action,status:'running',startedAt:new Date().toISOString()};
    const current=operation;
    void(action==='rebuild'?rebuild(c):c.repair()).then(result=>{current.status='complete';current.result=result;},e=>{current.status='failed';current.error=e instanceof AppError?e.message:'Operation failed; check database availability and retry';});
    res.status(202).json(operation);
  });
  app.get('/media/:aid/:file',async(req,res)=>{
    const aid=String(req.params.aid),file=String(req.params.file),path=mediaPath(aid,file);
    const {article}=await c.detail(aid);
    const permitted=[article.text,...article.image as string[],article.video,String(article.video).replace(/\.flv$/i,'.mp4')];
    if(!permitted.includes(file))throw new AppError('Media not referenced by this article',404);
    const meta=await media.stat(path),range=req.headers.range?parseRange(req.headers.range,meta.length):undefined;
    res.setHeader('Accept-Ranges','bytes');
    res.setHeader('Content-Type',({'.txt':'text/plain; charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.mp4':'video/mp4','.flv':'video/x-flv'} as Record<string,string>)[extname(file).toLowerCase()]||'application/octet-stream');
    res.setHeader('Content-Length',range?range.end-range.start+1:meta.length);
    if(range){res.status(206);res.setHeader('Content-Range',`bytes ${range.start}-${range.end}/${meta.length}`);}
    const response=await media.read(path,range?.start,range?range.end-range.start+1:undefined);
    if(!response.body)throw new AppError('Empty media stream',502);
    await pipeline(Readable.fromWeb(response.body as import('node:stream/web').ReadableStream),res);
  });
  app.use(express.static(resolve('dist/web')));
  app.use(express.static(resolve('web')));
  app.use((_req,res)=>res.status(404).json({error:'Not found'}));
  app.use((error:unknown,_req:Request,res:Response,_next:NextFunction)=>{
    if(res.headersSent){res.destroy();return;}
    const status=error instanceof AppError?error.status:error instanceof SyntaxError?400:503;
    res.status(status).json({error:error instanceof AppError?error.message:error instanceof SyntaxError?'Invalid JSON':'Database or storage operation failed; check Overview and retry'});
  });
  return app;
}
