import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, join, relative } from 'node:path';
import { createHash } from 'node:crypto';
import { composeProject } from '../../../studio/project/template-composer.ts';
import { runProjectDoctor } from '../../../studio/project/project-doctor.ts';
import { desktopTarget } from '../../../studio/contracts/desktop-target.ts';
const out=resolve('artifacts/engine-product/N12',`desktop-platforms-templates-${process.argv[2]}`);
mkdirSync(out);
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const walk=p=>readdirSync(p,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(p,e.name)):[join(p,e.name)]);
const files=[...walk('templates'),'studio/project/template-composer.ts','studio/project/project-doctor.ts','studio/contracts/desktop-target.ts'];
const sources=Object.fromEntries(files.sort().map(p=>[p.replaceAll('\\','/'),sha(p)]));
const target=desktopTarget(process.platform,process.arch),cases=[];
try {
 for(const preset of ['empty','empty-2d','empty-3d']) {
  const root=join(out,preset),manifest=composeProject({destination:root,templateRoot:resolve('templates'),name:'N12 Native Template',namespace:`n12-native-${preset}`,engineVersion:'0.1.1',preset});
  assert.equal(manifest.defaultTarget,target);assert.deepEqual(manifest.targets,[target]);
  const settings=JSON.parse(readFileSync(join(root,'settings/project.json')));
  assert.deepEqual(settings.buildTargets,[target],'New project settings must match the actual manifest target');
  const expected=process.platform==='win32'?'windows':'desktop';
  assert(existsSync(join(root,`build/${expected}.release.json`)));
  assert(existsSync(join(root,`build/${expected}.development.json`)));
  const report=runProjectDoctor(root);writeFileSync(join(root,'doctor.json'),JSON.stringify(report,null,2)+'\n');
  assert.equal(report.ok,true,JSON.stringify(report.diagnostics));
  assert(report.checks.some(c=>c.id==='runtime-contract'&&c.status==='passed'));
  cases.push({preset,target,status:'PASS',project:relative(process.cwd(),root).replaceAll('\\','/'),warnings:report.diagnostics.filter(d=>d.severity==='warning').map(d=>d.code)});
 }
 for(const [p,h] of Object.entries(sources))assert.equal(sha(p),h,p);
 writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',target,cases,sources,scope:'Actual current-host new mixed/2D/3D project target, build settings/configuration, delivered skills and native compiler admission. MCP handshake and Git initialization are explicit doctor warnings.'},null,2)+'\n');
 console.log('PASS',target,cases.length,'new project presets');
}catch(error){writeFileSync(join(out,'failure.json'),JSON.stringify({status:'FAIL',target,cases,sources,error:String(error),stack:error.stack},null,2)+'\n');throw error;}
