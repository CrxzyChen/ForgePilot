import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {build} from 'esbuild';
import {prepareNativeProjectDefinition} from '../../studio/compiler/native-project-loader.ts';
import {prepareNativePlayerPackage} from '../../studio/workspace/player-build-service.ts';
import {readJson,runEngineGate} from './evidence.ts';
import {walk} from '../r10/architecture-inventory.ts';

const fixturesPath='artifacts/r10-architecture/compiler-before/fixtures.json';
const fixtures=readJson(fixturesPath),base=resolve('artifacts/engine-functional/r17-native-scene-source-capture');
mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'compatibility-')),raw=join(out,'observations.json'),rows=[];
const deps=await build({entryPoints:[process.argv[1]],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
const inputs=new Set([process.argv[1],fixturesPath,'docs/design/R17-NATIVE-SCENE-SOURCE-CAPTURE-v1.json',process.execPath,...Object.keys(deps.metafile.inputs)]);
for(const fixture of fixtures){inputs.add(fixture.baseline);for(const path of walk(fixture.root))inputs.add(path);}
const cases=fixtures.map(fixture=>({id:fixture.preset+'/exact-old-fields-plus-admitted-source-and-identical-package',run(){
 const prior=readJson(fixture.baseline),manifest=fixture.manifest,path=manifest.entry.scene,bytes=readFileSync(join(fixture.root,path));
 const sceneSource={format:'native-scene-source/1',sceneId:JSON.parse(bytes).id,path,sourceSha256:createHash('sha256').update(bytes).digest('hex')};
 const actual=JSON.parse(JSON.stringify(prepareNativeProjectDefinition(fixture.root)));
 assert.deepEqual(actual,{...prior.definition,sceneSource});
 const packaged=prepareNativePlayerPackage(fixture.root,{id:manifest.id,name:manifest.name,version:manifest.engine.projectFormat},path,manifest.engine.version);
 assert.deepEqual(JSON.parse(JSON.stringify(packaged)),prior.package);
 rows.push({preset:fixture.preset,sceneSource,allPriorDefinitionFieldsEqual:true,playerPackageEqual:true});
 writeFileSync(raw,JSON.stringify(rows,null,2)+'\n');return rows.at(-1);
}}));
writeFileSync(raw,'[]\n');
const gate=await runEngineGate('R17','r17-studio-ai-delivery/1','scene-source-compiler-compatibility',process.argv.includes('--baseline')?'BASELINE':'EXPLICIT_SOURCE_METADATA_ADDITION_ONLY',cases,[...inputs],()=>[raw]);
console.log(JSON.stringify({gate:join(gate.output,'result.json'),raw:out,status:gate.report.status,qualification:'NOT_RUN'}));
