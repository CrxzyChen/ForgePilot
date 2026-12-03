import assert from 'node:assert/strict';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {join,resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
import {createPointLightProject} from './engine/point-light-project-fixture.ts';
const out=fs.mkdtempSync(resolve('artifacts/studio-deferred-history-')),f=createPointLightProject(join(out,'fixture'));
const history=join(f.root,'.aigame/local/workspace-history.json'),pending=join(dirname(history),'pending-workspace-transaction.json'),file=join(f.root,'scripts/history-value.txt');fs.mkdirSync(dirname(history),{recursive:true});fs.writeFileSync(file,'before');
const entry={id:'existing',label:'Existing history',createdAt:'2026-10-27T00:00:00Z',before:[{path:'scripts/history-value.txt',content:'original'}],after:[{path:'scripts/history-value.txt',content:'before'}]};
fs.writeFileSync(history,JSON.stringify({schemaVersion:'1.0.0',cursor:1,entries:[entry]}));
const open=()=>new StudioCommandRegistry({projectRoot:f.root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
const originalRead=fs.readFileSync;let reads=0;
fs.readFileSync=(path,...args)=>{if(String(path)===history)reads++;return originalRead(path,...args);};syncBuiltinESMExports();
let registry;
try{
 registry=open();assert.equal(reads,0,'Read-only construction must not deserialize undo payloads');
 const audit=registry.execute('audit.list',{}).data;assert.equal(audit.events.length,1);assert.equal(audit.events[0].id,'existing');assert(reads>0,'Explicit history access must retain durable history');registry.dispose();
 reads=0;registry=open();assert.equal(reads,0);
 registry.execute('project.file.write',{path:'scripts/history-value.txt',baseHash:createHash('sha256').update('before').digest('hex'),content:'changed'});
 const saved=JSON.parse(originalRead(history,'utf8'));assert.equal(saved.entries.length,2);assert.equal(saved.entries[0].id,'existing');assert.equal(saved.cursor,2);registry.dispose();
 fs.writeFileSync(file,'partial');fs.writeFileSync(pending,JSON.stringify({schemaVersion:'1.0.0',phase:'prepared',entry:{id:'interrupted',label:'Interrupted',createdAt:entry.createdAt,before:[{path:'scripts/history-value.txt',content:'changed'}],after:[{path:'scripts/history-value.txt',content:'partial'}]}}));
 reads=0;registry=open();assert(reads>0,'Pending recovery must still load durable state at startup');assert.equal(originalRead(file,'utf8'),'changed');assert(!fs.existsSync(pending));
 assert.equal(registry.execute('audit.list',{}).data.events.length,2);registry.dispose();
 // Conflicting external writes remain failures and preserve both source and journal.
 fs.writeFileSync(file,'external');fs.writeFileSync(pending,JSON.stringify({schemaVersion:'1.0.0',phase:'prepared',entry:{...entry,id:'conflict',before:[{path:'scripts/history-value.txt',content:'changed'}],after:[{path:'scripts/history-value.txt',content:'partial'}]}}));
 assert.throws(open,e=>e.code==='WORKSPACE_RECOVERY_CONFLICT');assert.equal(originalRead(file,'utf8'),'external');assert(fs.existsSync(pending));
 fs.writeFileSync(join(out,'result.json'),JSON.stringify({status:'passed',cases:['no eager history read','explicit audit loads existing history','first write preserves prior undo entries','startup recovers interrupted write','conflict fails and preserves source/journal']},null,2));console.log('PASS',out);
}finally{registry?.dispose();fs.readFileSync=originalRead;syncBuiltinESMExports();}
