export type Kind = 'users' | 'articles' | 'reads';
export type Granularity = 'daily' | 'weekly' | 'monthly';
export type Row = Record<string, string | number | string[]>;
export interface User extends Row { id: string; uid: string; region: string; timestamp: number; obtainedCredits: number }

export class AppError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
export const fields: Record<Kind, string[]> = {
  users: ['id','timestamp','uid','name','gender','email','phone','dept','grade','language','region','role','preferTags','obtainedCredits'],
  articles: ['id','timestamp','aid','title','category','abstract','articleTags','authors','language','text','image','video'],
  reads: ['id','timestamp','uid','aid','readTimeLength','agreeOrNot','commentOrNot','commentDetail','shareOrNot'],
};
export function kindOf(value: string): Kind {
  if (!Object.hasOwn(fields,value)) throw new AppError('Unknown table');
  return value as Kind;
}
export function integer(value: unknown, name: string, max = Number.MAX_SAFE_INTEGER): number {
  if (!['string','number'].includes(typeof value) || String(value).trim() === '') throw new AppError(`${name} must be an integer`);
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0 || n > max) throw new AppError(`${name} must be an integer between 0 and ${max}`);
  return n;
}
export function mediaName(value: unknown): string {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_.-]*$/.test(value) || value === '.' || value === '..' || value.length > 255) throw new AppError('Invalid media filename');
  return value;
}
export function normalize(kind: Kind, input: Record<string, unknown>): Row {
  const data = { ...input };
  if ('aggreeOrNot' in data) { if (!('agreeOrNot' in data)) data.agreeOrNot = data.aggreeOrNot; delete data.aggreeOrNot; }
  for (const key of Object.keys(data)) if (!fields[kind].includes(key)) throw new AppError(`Unknown field: ${key}`);
  const result: Row = {};
  for (const key of fields[kind]) {
    const value = data[key];
    if (value === undefined || value === null) throw new AppError(`Missing field: ${key}`);
    if (['timestamp','obtainedCredits','readTimeLength','agreeOrNot','commentOrNot','shareOrNot'].includes(key)) {
      result[key] = integer(value,key,key.endsWith('OrNot') ? 1 : key === 'timestamp' ? 8640000000000000 : Number.MAX_SAFE_INTEGER);
    } else if (key === 'image') {
      const names = Array.isArray(value) ? value : String(value).split(',').filter(Boolean);
      result[key] = names.map(mediaName);
    } else {
      const maxLength=['abstract','articleTags','authors','preferTags','commentDetail'].includes(key)?10000:key==='title'?512:['gender','region'].includes(key)?32:key==='language'?32:255;
      if (typeof value !== 'string' || value.length > maxLength) throw new AppError(`Invalid text field: ${key}`);
      if (['uid','aid'].includes(key) && !/^\d{1,18}$/.test(value)) throw new AppError(`Invalid ${key}`);
      if (key === 'id' && !/^[a-zA-Z0-9_-]{1,64}$/.test(value)) throw new AppError('Invalid id');
      result[key] = ['text','video'].includes(key) ? mediaName(value) : value;
    }
  }
  if (kind === 'users') {
    if (result.region === 'HongKong') result.region = 'Hong Kong';
    if (!['Beijing','Hong Kong'].includes(String(result.region))) throw new AppError('Region must be Beijing or Hong Kong');
  }
  if (kind === 'articles' && !['science','technology'].includes(String(result.category))) throw new AppError('Category must be science or technology');
  return result;
}
export function granularityOf(value: string): Granularity {
  if (!['daily','weekly','monthly'].includes(value)) throw new AppError('Invalid granularity');
  return value as Granularity;
}
export function periodStart(timestamp: number, granularity: Granularity): number {
  const d = new Date(integer(timestamp,'timestamp',8640000000000000));
  d.setUTCHours(0,0,0,0);
  if (granularity === 'weekly') d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
  if (granularity === 'monthly') d.setUTCDate(1);
  return d.getTime();
}
export function numericIdCompare(a: string, b: string): number {
  const aa = BigInt(a), bb = BigInt(b);
  return aa < bb ? -1 : aa > bb ? 1 : a.localeCompare(b);
}
