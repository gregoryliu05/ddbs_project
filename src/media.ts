import {createReadStream} from 'node:fs';
import {request as httpRequest} from 'node:http';
import {request as httpsRequest} from 'node:https';
import {stat} from 'node:fs/promises';
import {AppError,mediaName} from './model.js';
import type {Row} from './model.js';
export async function validateArticleMedia(store:Pick<MediaStore,'stat'>,row:Row){
  const video=String(row.video);
  const files=[row.text,...row.image as string[],video,video?video.replace(/\.flv$/i,'.mp4'):''].filter(Boolean);
  for(const file of new Set(files.map(String)))await store.stat(mediaPath(String(row.aid),file));
}
export function mediaPath(aid:string,file:string){
  if(!/^\d{1,18}$/.test(aid)||!mediaName(file))throw new AppError('Invalid media path');
  return `/articles/article${aid}/${file}`;
}
export function parseRange(header:string,size:number){
  const match=/^bytes=(\d*)-(\d*)$/.exec(header);
  if(!match||(!match[1]&&!match[2])||!size)throw new AppError('Unsatisfiable media range',416);
  const start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));
  const end=match[1]?(match[2]?Math.min(size-1,Number(match[2])):size-1):size-1;
  if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>=size||end<start)throw new AppError('Unsatisfiable media range',416);
  return {start,end};
}
interface MediaOptions {url:string;root:string;map:Record<string,string>}
export async function fetchHeaders(url:URL,init:RequestInit,timeout=15000){
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeout);
  try{return await fetch(url,{...init,signal:controller.signal});}finally{clearTimeout(timer);}
}
function streamed(response:Response){
  if(!response.body)return response;
  const reader=response.body.getReader();
  return new Response(new ReadableStream<Uint8Array>({
    async pull(controller){
      let stalled=false;
      // Count only time waiting for HDFS data, not time the browser applies backpressure.
      const timer=setTimeout(()=>{stalled=true;void reader.cancel();},120000);
      try{const next=await reader.read();if(stalled)throw new AppError('Media stream stalled; retry the request',504);if(next.done)controller.close();else controller.enqueue(next.value);}
      catch(e){controller.error(e);}finally{clearTimeout(timer);}
    },
    cancel(reason){return reader.cancel(reason);},
  }),{status:response.status,statusText:response.statusText,headers:response.headers});
}
export class MediaStore {
  constructor(readonly options:MediaOptions){}
  private url(path:string,op:string,params:Record<string,string>={}){
    if(!path.startsWith(this.options.root+'/')||path.includes('..')||!/^\/[a-zA-Z0-9_./-]+$/.test(path))throw new AppError('Invalid media namespace');
    const url=new URL('/webhdfs/v1'+path,this.options.url);url.search=new URLSearchParams({op,'user.name':'root',...params}).toString();return url;
  }
  private redirect(location:string){
    const url=new URL(location),base=new URL(this.options.url);
    const mapped=this.options.map[url.host];
    if(url.protocol!=='http:'&&url.protocol!=='https:')throw new AppError('Invalid HDFS redirect',502);
    if(mapped)url.host=mapped;
    else if(url.host!==base.host)throw new AppError('Unconfigured HDFS redirect host',502);
    return url;
  }
  async request(path:string,op:string,params:Record<string,string>={},method='GET'){
    let response=await fetchHeaders(this.url(path,op,params),{method,redirect:'manual'});
    if(response.status===307){const location=response.headers.get('location');await response.body?.cancel();if(!location)throw new AppError('Missing HDFS redirect',502);response=await fetchHeaders(this.redirect(location),{method,redirect:'error'},30000);}
    if(!response.ok){await response.body?.cancel();throw new AppError(response.status===404?'Media file not found':'HDFS request failed',response.status===404?404:502);}
    return op==='OPEN'?streamed(response):response;
  }
  async stat(path:string):Promise<{length:number;type:string;replication:number}> {return (await (await this.request(path,'GETFILESTATUS')).json() as {FileStatus:{length:number;type:string;replication:number}}).FileStatus;}
  read(path:string,start?:number,length?:number){return this.request(path,'OPEN',{...(start===undefined?{}:{offset:String(start)}),...(length===undefined?{}:{length:String(length)})});}
  async locations(path:string){const meta=await this.stat(path);return {path,metadata:meta,blocks:await (await this.request(path,'GETFILEBLOCKLOCATIONS',{offset:'0',length:String(meta.length)})).json()};}
  async upload(path:string,local:string){
    const size=(await stat(local)).size;
    const first=await fetch(this.url(path,'CREATE',{overwrite:'true',replication:'2'}),{method:'PUT',redirect:'manual',signal:AbortSignal.timeout(15000)});
    const location=first.headers.get('location');await first.body?.cancel();
    if(first.status!==307||!location)throw new AppError('HDFS upload could not start',502);
    const target=this.redirect(location);
    // DataNodes emit an unsolicited 100 Continue; node:http accepts this valid interim response.
    await new Promise<void>((resolve,reject)=>{
      const req=(target.protocol==='https:'?httpsRequest:httpRequest)(target,{method:'PUT',headers:{'Content-Length':String(size)}},res=>{
        res.resume();res.on('end',()=>res.statusCode===201?resolve():reject(new AppError('HDFS upload failed',502)));
        res.on('error',reject);
      });
      req.on('error',reject);req.setTimeout(30000,()=>req.destroy(new Error('Media upload timed out')));
      const stream=createReadStream(local);stream.on('error',e=>req.destroy(e));req.on('close',()=>stream.destroy());stream.pipe(req);
    });
    const remote=await this.stat(path);if(remote.length!==size)throw new AppError('Uploaded media size mismatch',502);
    return remote;
  }
  async status(){
    try{
      const url=new URL('/jmx?qry=Hadoop:service=NameNode,name=NameNodeInfo',this.options.url);
      const response=await fetch(url,{signal:AbortSignal.timeout(3000)});
      const info=(await response.json() as {beans:Record<string,unknown>[]}).beans[0];
      let content:unknown=null;
      try{content=(await (await this.request(this.options.root+'/','GETCONTENTSUMMARY')).json() as Record<string,unknown>).ContentSummary;}catch{}
      return {online:true,root:this.options.root,content,liveNodes:JSON.parse(String(info.LiveNodes||'{}')),total:info.Total,used:info.Used};
    }catch{return {online:false,root:this.options.root,error:'HDFS unavailable'};}
  }
}
