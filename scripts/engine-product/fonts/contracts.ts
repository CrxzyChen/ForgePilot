import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,resolve} from 'node:path';
import Ajv from 'ajv';
import {admitProjectFonts} from '../../../studio/compiler/native-ui-project-fonts.ts';
import {nativeUiCatalogSelection} from '../../../studio/compiler/native-ui-catalog.ts';
import {nativeProjectPresentationSelection} from '../../../studio/compiler/native-project-presentation-selection.ts';
const out=resolve(process.argv[2]!);mkdirSync(out);
const bytes=readFileSync('fixtures/engine/text/notosans.ttf'),hash=createHash('sha256').update(bytes).digest('hex');
const source={version:'text-font-set/1',id:'fonts:main',fonts:[{id:'font:latin',path:'fonts/latin.ttf',sha256:hash,bytes:bytes.length,index:0,variations:{wght:400}}],fallback:['font:latin'],language:'und',direction:'auto',features:{liga:1}};
const schema=JSON.parse(readFileSync('schemas/text-font-set.schema.json','utf8')),validate=new Ajv({strict:false}).compile(schema);
assert(validate(source));assert.deepEqual(admitProjectFonts(source,()=>bytes),source);
const cases=['exact-verified-font-resource'];
const catalogSchema=JSON.parse(readFileSync('schemas/native-ui-catalog-v6.schema.json','utf8'));
const catalogValidator=new Ajv({strict:false}).addSchema(schema).compile(catalogSchema);
assert(catalogValidator({version:'native-ui-catalog/6',entry:'ui:main',font:source,documents:[{id:'ui:main',source:'ui/main.json',bindings:[],stateBindings:[]}]}));cases.push('catalog6-schema-resolves-versioned-font-contract');
for(const [name,change] of [
 ['version',(v:any)=>v.version='text-font-set/2'],['empty',(v:any)=>v.fonts=[]],['oversize',(v:any)=>v.fonts[0].bytes=32*1024*1024+1],['hash',(v:any)=>v.fonts[0].sha256='0'.repeat(64)],
 ['duplicate-face',(v:any)=>v.fonts.push({...v.fonts[0]})],['fallback',(v:any)=>v.fallback=['font:absent']],['duplicate-fallback',(v:any)=>v.fallback.push('font:latin')],['path',(v:any)=>v.fonts[0].path='../latin.ttf'],['axis',(v:any)=>v.fonts[0].variations={weight:400}],['feature',(v:any)=>v.features={liga:-1}],['language',(v:any)=>v.language=''],['unknown',(v:any)=>v.systemFallback=true],
] as const){const v=structuredClone(source);change(v);assert.throws(()=>admitProjectFonts(v,()=>bytes));cases.push(name);}
assert.throws(()=>admitProjectFonts(source,()=>bytes.subarray(1)));cases.push('short-resource');
const selection={version:'native-ui-catalog/6',source:'ui/catalog.json'};assert.deepEqual(nativeUiCatalogSelection(selection),selection);
assert.deepEqual(nativeProjectPresentationSelection('game-project/10',selection,undefined).ui,selection);assert.throws(()=>nativeProjectPresentationSelection('game-project/9',selection,undefined));cases.push('explicit-catalog6-project10-migration');
writeFileSync(join(out,'result.json'),JSON.stringify({status:'PASS',cases,inputs:Object.fromEntries(['scripts/engine-product/fonts/contracts.ts','schemas/text-font-set.schema.json','schemas/native-ui-catalog-v6.schema.json','studio/compiler/native-ui-project-fonts.ts','studio/compiler/native-ui-catalog.ts','studio/compiler/native-project-presentation-selection.ts','studio/contracts/text-font-set.ts','fixtures/engine/text/notosans.ttf'].map(p=>[p,createHash('sha256').update(readFileSync(p)).digest('hex')]))},null,2)+'\n',{flag:'wx'});console.log('PASS',cases.length,'font contract cases');
