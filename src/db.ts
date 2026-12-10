import mysql, { type Pool, type PoolConnection, type ResultSetHeader } from 'mysql2/promise';
import type { Config } from './config.js';
export type SqlRecord = Record<string, any>;
export type SqlValue = string | number | boolean | null | Date | Buffer;
export class Database {
  readonly pools: [Pool,Pool];
  writers: PoolConnection[] = [];
  guard: () => void = () => {};
  constructor(readonly config: Config) { this.pools = config.sites.map(s => mysql.createPool(s)) as [Pool,Pool]; }
  async rows<T = SqlRecord>(site: number, sql: string, args: unknown[] = []): Promise<T[]> {
    const [rows] = await this.pools[site].query(sql,args); return rows as T[];
  }
  async execute(site: number, sql: string, args: SqlValue[] = []): Promise<ResultSetHeader> {
    this.guard();
    const [result] = await (this.writers[site] || this.pools[site]).execute(sql,args); return result as ResultSetHeader;
  }
  async write(site:number,sql:string,args:unknown[]=[]) {
    this.guard();
    return (this.writers[site] || this.pools[site]).query(sql,args);
  }
  async transaction<T>(site: number, fn: (conn: PoolConnection) => Promise<T>): Promise<T> {
    this.guard();
    const c = this.writers[site] || await this.pools[site].getConnection();
    try { await c.beginTransaction(); const result = await fn(c); this.guard(); await c.commit(); return result; }
    catch (e) { try {await c.rollback();} catch {} throw e; } finally { if(!this.writers[site])c.release(); }
  }
  async close() { await Promise.all(this.pools.map(p=>p.end())); }
}
