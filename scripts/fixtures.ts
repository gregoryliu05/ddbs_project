import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fixture} from '../test/fixtures.js';
const dir=resolve(process.argv[2]||'data/fixture');await mkdir(dir,{recursive:true});
for(const [kind,name]of [['users','user.dat'],['articles','article.dat'],['reads','read.dat']] as const)await writeFile(join(dir,name),fixture[kind].map(r=>JSON.stringify(r)).join('\n')+'\n');
console.log(`Wrote small correctness fixture to ${dir}. This is not the course-scale dataset.`);
