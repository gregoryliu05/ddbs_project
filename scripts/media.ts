import {config} from '../src/config.js';
import {MediaStore,mediaPath} from '../src/media.js';
import {createReadStream} from 'node:fs';
import {createInterface} from 'node:readline';
import {access,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {spawn} from 'node:child_process';
import {normalize} from '../src/model.js';
import {runBounded,publishFile,saveJson,retryNetwork} from '../src/jobs.js';
const [dirArg,mode='upload',resume]=process.argv.slice(2);
if(!dirArg||!['upload','convert','verify'].includes(mode))throw new Error('Usage: npm run media -- DATA_DIRECTORY [upload|convert|verify]');
const dir=resolve(dirArg),conf=config(),store=new MediaStore({url:conf.hdfsUrl,root:conf.hdfsRoot,map:conf.hdfsMap});
const manifestFile=join(dir,'media-manifest.json');
let manifest:Record<string,{bytes:number;sha256:string;verified:boolean}>={};
try{manifest=JSON.parse(await readFile(manifestFile,'utf8'));}catch{}
const hash=async(path:string)=>{const h=createHash('sha256');for await(const chunk of createReadStream(path))h.update(chunk);return h.digest('hex');};
const conversionCache=new Map<string,string>();
const run=(args:string[])=>new Promise<void>((resolve,reject)=>{const child=spawn('ffmpeg',args,{stdio:['ignore','ignore','pipe']});let error='';child.stderr.on('data',x=>{error=(error+x).slice(-1500);});child.on('error',reject);child.on('exit',code=>code===0?resolve():reject(new Error(error)));});
let pendingSave=Promise.resolve();
const checkpoint=()=>{pendingSave=pendingSave.then(()=>saveJson(manifestFile,manifest));return pendingSave;};
let completed=0;

const handle=async(row:Record<string,any>)=>{
  const aid=String(row.aid),base=join(dir,'articles',`article${aid}`);
  if(mode==='convert'){
    if(!row.video)return;
    const input=join(base,row.video),output=input.replace(/\.flv$/i,'.mp4');
    const sha=await hash(input);
    try{const saved=JSON.parse(await readFile(output+'.json','utf8'));if(saved.source===sha&&saved.output===await hash(output))return;}catch{}
    const cached=conversionCache.get(sha);
    if(cached){const {copyFile}=await import('node:fs/promises');await publishFile(output,tmp=>copyFile(cached,tmp));await saveJson(output+'.json',{source:sha,output:await hash(output)});return;}
    // Conversion runs sequentially; identical source videos are transcoded only once.
    await publishFile(output,tmp=>run(['-v','error','-y','-i',input,'-c:v','libx264','-preset','fast','-crf','25','-c:a','aac','-movflags','+faststart',tmp]));await saveJson(output+'.json',{source:sha,output:await hash(output)});conversionCache.set(sha,output);return;
  }
  for(const file of [row.text,...row.image,row.video,row.video?String(row.video).replace(/\.flv$/i,'.mp4'):''].filter(Boolean)){
    const local=join(base,file),path=mediaPath(aid,file),sha=await hash(local);
    if(mode==='verify'&&resume==='--resume'&&manifest[path]?.verified&&manifest[path].sha256===sha&&(await store.stat(path)).length===manifest[path].bytes)continue;
    await retryNetwork(async()=>{
    if(mode==='upload'){
      let skip=false;
      if(manifest[path]?.sha256===sha)try{skip=(await store.stat(path)).length===manifest[path].bytes;}catch{}
      if(!skip){const remote=await store.upload(path,local);manifest[path]={bytes:remote.length,sha256:sha,verified:false};}
    }else{
      delete manifest[path];
      const h=createHash('sha256'),response=await store.read(path);if(!response.body)throw new Error('Empty HDFS response');
      let bytes=0;for await(const chunk of response.body){h.update(chunk);bytes+=chunk.length;}
      if(h.digest('hex')!==sha)throw new Error(`Checksum mismatch: ${path}`);
      manifest[path]={bytes,sha256:sha,verified:true};
    }
    });
  }
};
async function* articles(){
  for await(const line of createInterface({input:createReadStream(join(dir,'article.dat')),crlfDelay:Infinity})) {
    if(line.trim())yield normalize('articles',JSON.parse(line));
  }
}
try{
  await runBounded(articles(),async row=>{
    await handle(row);completed++;
    if(completed%100===0){console.log(`${mode}: ${completed} articles`);await checkpoint();}
  },mode==='convert'?1:4);
}finally{await checkpoint();}
console.log(`${mode} complete. Manifest entries: ${Object.keys(manifest).length}`);
