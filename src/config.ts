import { AppError, integer } from './model.js';
import type { PoolOptions } from 'mysql2/promise';
export interface Config { sites: [PoolOptions, PoolOptions]; port: number; host: string; hdfsUrl: string; hdfsRoot: string; hdfsMap: Record<string,string> }
export function config(env = process.env): Config {
  for (const key of ['DB_USER','DB_PASSWORD','DB_NAME']) if (!env[key]) throw new AppError(`Set ${key} in the environment`);
  if (!/^[a-zA-Z0-9_]+$/.test(env.DB_NAME!)) throw new AppError('Invalid DB_NAME');
  const site = (n: number): PoolOptions => ({ host: env[`DB${n}_HOST`] || '127.0.0.1', port: integer(env[`DB${n}_PORT`] || (n === 1 ? '13306' : '13307'),'DB port',65535), user: env.DB_USER, password: env.DB_PASSWORD, database: env.DB_NAME, connectionLimit: 8, connectTimeout: 5000, charset:'utf8mb4', supportBigNumbers:true, bigNumberStrings:false, timezone:'Z' });
  return { sites:[site(1),site(2)], port:integer(env.PORT || '3000','PORT',65535), host:env.HOST || '127.0.0.1', hdfsUrl:env.HDFS_URL || 'http://127.0.0.1:19870', hdfsRoot:'/articles', hdfsMap:JSON.parse(env.HDFS_REDIRECT_MAP || '{"datanode1:9864":"127.0.0.1:19864","datanode2:9864":"127.0.0.1:19865"}') as Record<string,string> };
}
