import {cpSync,readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs';
import {resolve,relative,join,dirname,sep} from 'node:path';
import {createHash} from 'node:crypto';
import {dynamicBehaviorSource} from './n15-dynamic-behavior-source.mjs';
const [sourceArg,outArg]=process.argv.slice(2),source=resolve(sourceArg),out=resolve(outArg);
cpSync(source,out,{recursive:true,filter:p=>!relative(source,p).split(sep).some(x=>['.aigame','out','.ai','.codex','.agents','.git','node_modules'].includes(x))});
const files=dynamicBehaviorSource(out,readFileSync('sdk/game-sdk/game-sdk.d.ts','utf8'));
files['scripts/dynamic-wave.ts']='// Dynamic instances keep state and authorization on their own objects.\n'+files['scripts/dynamic-wave.ts'];
for(const[p,s]of Object.entries(files)){mkdirSync(dirname(join(out,p)),{recursive:true});writeFileSync(join(out,p),s);}
const inventory=Object.fromEntries(readdirSync(out,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>{const p=join(e.parentPath,e.name);return[relative(out,p).replaceAll('\\','/'),createHash('sha256').update(readFileSync(p)).digest('hex')];}).sort(([a],[b])=>a<b?-1:1));
writeFileSync(out+'-source.json',JSON.stringify({status:'SOURCE_PREPARATION_NOT_GUI_ACCEPTANCE',source,files:inventory,changes:Object.keys(files)},null,2));
console.log(out);
