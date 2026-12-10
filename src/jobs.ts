/** Propagate worker failures even if the promise settles between iterator yields. */
import {writeFile,rename,rm} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {extname} from 'node:path';
export async function retryNetwork<T>(work:()=>Promise<T>,delay=1000):Promise<T>{
  for(let attempt=0;;attempt++){
    try{return await work();}catch(e){
      const transient=e instanceof TypeError||(e instanceof DOMException&&['TimeoutError','AbortError'].includes(e.name));
      if(!transient||attempt>=2)throw e;
      await new Promise(r=>setTimeout(r,delay*(attempt+1)));
    }
  }
}
export async function publishFile(path:string,produce:(temporary:string)=>Promise<void>){
  const temporary=path+'.'+randomUUID()+'.tmp'+extname(path);
  try{await produce(temporary);await rename(temporary,path);}finally{await rm(temporary,{force:true});}
}
export async function saveJson(path:string,value:unknown){await publishFile(path,tmp=>writeFile(tmp,JSON.stringify(value,null,2)+'\n'));}
export async function runBounded<T>(items:AsyncIterable<T>,work:(item:T)=>Promise<void>,concurrency:number){
  const active=new Set<Promise<void>>();let failure:unknown;
  try{
    for await(const item of items){
      if(failure)throw failure;
      const task=work(item).catch(e=>{failure??=e;});active.add(task);
      void task.then(()=>active.delete(task));
      if(active.size>=concurrency)await Promise.race(active);
    }
  }finally{await Promise.all(active);}
  if(failure)throw failure;
}
