import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync} from 'node:fs';
import {resolve,join,relative} from 'node:path';
import {physicsFixture} from '../physics/fixture.mjs';
import {mixedFixture} from './fixture.mjs';
import {runProjectDoctor} from '../../../studio/project/project-doctor.ts';
assert.equal(process.argv.length,3,'Usage: node scripts/engine-product/vertical/generate.mjs <new-directory>');
const out=resolve(process.argv[2]);mkdirSync(out);const projects=[];
for(const kind of ['2d','3d','mixed']){
 const parent=join(out,kind);mkdirSync(parent);
 const fixture=kind==='mixed'?mixedFixture(parent):physicsFixture(parent,kind==='2d'?2:3),root=fixture.root??parent;
 const doctor=runProjectDoctor(root);assert.equal(doctor.ok,true,JSON.stringify(doctor.diagnostics));
 projects.push({kind,root:relative(out,root),status:'PASS_AUTHORING_AND_COMPILER_ADMISSION',doctor});
}
writeFileSync(join(out,'projects.json'),JSON.stringify({version:'n12-neutral-slices/1',projects,scope:'Fresh current templates and installed Game SDK; Doctor is not runtime acceptance. Run ordinary and export checks separately.'},null,2)+'\n',{flag:'wx'});
console.log('Created and admitted2D/3D/mixed source projects at',out);
