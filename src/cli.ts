import {config} from './config.js';
import {Coordinator} from './coordinator.js';
import {createApp} from './server.js';
import {rankings,rebuild} from './analytics.js';
import {AppError,granularityOf,integer,kindOf} from './model.js';
const [command,...args]=process.argv.slice(2);
if(!command){console.log('Commands: init | import DIR | rebuild | repair | status | list TABLE [FILTER_JSON] | insert TABLE JSON | update TABLE ID JSON | rankings GRANULARITY [EPOCH_MS] | serve');process.exit(0);}
let c:Coordinator|undefined;
try{
  c=await Coordinator.open(config());
  let result:unknown;
  switch(command){
    case 'init':result={initialized:true};break;
    case 'import':if(!args[0])throw new AppError('Provide a directory containing user.dat, article.dat and read.dat');result=await c.importDirectory(args[0]);break;
    case 'rebuild':result=await rebuild(c);break;
    case 'repair':result=await c.repair();break;
    case 'status':result=await c.status();break;
    case 'list':result=await c.list(kindOf(args[0]),JSON.parse(args[1]||'{}'));break;
    case 'insert':result=await c.insert(kindOf(args[0]),JSON.parse(args[1]));break;
    case 'update':result=await c.update(kindOf(args[0]),args[1],JSON.parse(args[2]));break;
    case 'rankings':result=await rankings(c,granularityOf(args[0]),args[1]?integer(args[1],'period'):undefined);break;
    case 'serve':{
      const server=createApp(c).listen(c.config.port,c.config.host,()=>console.log(`Dashboard: http://${c!.config.host}:${c!.config.port}`));
      const stop=()=>{server.close(()=>{void c!.close().then(()=>process.exit(0));});};
      process.once('SIGINT',stop);process.once('SIGTERM',stop);break;
    }
    default:throw new AppError('Unknown command');
  }
  if(command!=='serve'){console.log(JSON.stringify(result,null,2));await c.close();}
}catch(error){console.error(error instanceof AppError?error.message:'Command failed. Check the configuration and database/storage availability.');if(c)await c.close();process.exitCode=1;}
