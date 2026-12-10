import type { Database } from './db.js';
const base = 'id VARCHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY, timestamp BIGINT UNSIGNED NOT NULL';
export const ddl = [
  `CREATE TABLE IF NOT EXISTS users (${base}, uid VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE, name VARCHAR(255) NOT NULL, gender VARCHAR(64) NOT NULL, email VARCHAR(255) NOT NULL, phone VARCHAR(255) NOT NULL, dept VARCHAR(255) NOT NULL, grade VARCHAR(255) NOT NULL, language VARCHAR(32) NOT NULL, region VARCHAR(32) NOT NULL, role VARCHAR(255) NOT NULL, preferTags TEXT NOT NULL, obtainedCredits BIGINT UNSIGNED NOT NULL, INDEX(region), INDEX(name))`,
  `CREATE TABLE IF NOT EXISTS articles (${base}, aid VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE, title VARCHAR(512) NOT NULL, category VARCHAR(32) NOT NULL, abstract TEXT NOT NULL, articleTags TEXT NOT NULL, authors TEXT NOT NULL, language VARCHAR(32) NOT NULL, text VARCHAR(255) NOT NULL, image JSON NOT NULL, video VARCHAR(255) NOT NULL, INDEX(category), INDEX(title))`,
  `CREATE TABLE IF NOT EXISTS \`reads\` (${base}, uid VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, aid VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL, readTimeLength BIGINT UNSIGNED NOT NULL, agreeOrNot TINYINT UNSIGNED NOT NULL, commentOrNot TINYINT UNSIGNED NOT NULL, commentDetail TEXT NOT NULL, shareOrNot TINYINT UNSIGNED NOT NULL, INDEX(uid,timestamp,id), INDEX(aid,timestamp), INDEX(timestamp))`,
  `CREATE TABLE IF NOT EXISTS be_read (${base}, aid VARCHAR(18) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE, readNum BIGINT NOT NULL, readUidList JSON NOT NULL, commentNum BIGINT NOT NULL, commentUidList JSON NOT NULL, agreeNum BIGINT NOT NULL, agreeUidList JSON NOT NULL, shareNum BIGINT NOT NULL, shareUidList JSON NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS popular_rank (${base.replace("BIGINT UNSIGNED", "BIGINT")}, temporalGranularity VARCHAR(16) NOT NULL, articleAidList JSON NOT NULL, UNIQUE(temporalGranularity,timestamp))`,
  `CREATE TABLE IF NOT EXISTS control (id TINYINT PRIMARY KEY, dirty BOOLEAN NOT NULL DEFAULT TRUE, generation VARCHAR(64), intent JSON, job JSON)`,
  `INSERT IGNORE INTO control(id,dirty) VALUES(1,TRUE)`,
];
export async function initialize(db: Database) {
  for (const site of [0,1]) {
    for (const sql of ddl) await db.execute(site,sql);
    for(const table of ['users','articles','reads','be_read','popular_rank']) {
      const columns=await db.rows(site,`SHOW FULL COLUMNS FROM \`${table}\``);
      for(const col of columns) {
        if(['id','uid','aid'].includes(col.Field)&&col.Collation!=='ascii_bin')await db.execute(site,`ALTER TABLE \`${table}\` MODIFY \`${col.Field}\` VARCHAR(${col.Field==='id'?64:18}) CHARACTER SET ascii COLLATE ascii_bin NOT NULL`);
        if(table==='popular_rank'&&col.Field==='timestamp'&&String(col.Type).includes('unsigned'))await db.execute(site,'ALTER TABLE popular_rank MODIFY timestamp BIGINT NOT NULL');
      }
    }
  }
}
