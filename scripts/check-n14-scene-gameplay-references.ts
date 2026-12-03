import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createProjectReferenceGraph} from '../studio/workspace/project-reference-graph.ts';
import {StudioLanguageService} from '../studio/workspace/studio-language-service.ts';
import {StudioCommandRegistry} from '../studio/workspace/studio-command-registry.ts';
const out=resolve('artifacts/engine-product/N14/03-scene-gameplay/large-01'),root=join(out,'frontier');
const old=new StudioLanguageService(join(out,'references-project')).references();
const expected=JSON.parse(readFileSync('artifacts/c05-inspector-references-20261105/candidate-measure.json','utf8'));
const links=createProjectReferenceGraph(old).objectLinks('scenes/prefab-workshop.game.json','game-7f6be94fca:c05/lanternpair');
assert.equal(links.length,2);assert.deepEqual(links,expected.links);
const service=new StudioLanguageService(root),index=service.references();assert(index.symbols.length>7000);
const selected={path:'scenes/main.game.json',id:'game-7f6be94fca:wagon-body'};
const graph=createProjectReferenceGraph(index),local=graph.objectLinks(selected.path,selected.id),query=service.references(selected);
assert(local.length>0);assert.deepEqual(graph.select(selected),query);
assert(!local.some(x=>x.kind==='object'&&x.id!==selected.id),'shared types do not pull in unrelated objects');
const registry=new StudioCommandRegistry({projectRoot:root,kernelCliPath:resolve('target/debug/kernelctl.exe')});
try{const refresh=registry.execute('project.refresh');assert(refresh.snapshot.files.some(f=>f.path===selected.path));writeFileSync(join(out,'references.json'),JSON.stringify({status:'PASS',originalLinks:expected.inspectorLinks,links,symbols:index.symbols.length,edges:index.references.length,local,refresh:'PASS',limits:['Original publication-refresh timeout root cause not independently established; no latency qualification.','Frozen large-project sources; actual user project untouched.']},null,2)+'\n');}finally{registry.dispose();}
console.log('PASS large project references and refresh');
