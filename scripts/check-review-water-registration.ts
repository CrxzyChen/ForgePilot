import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {Ajv2020} from 'ajv/dist/2020.js';
import register from '../docs/design/ADR0029-CURRENT-EVOLUTION.json' with {type:'json'};
import waterRegistration from '../docs/design/ADR0029-WATER-REGISTRATION-2026-11-18.json' with {type:'json'};
import {schemaPredecessor,validateSchemaAgainstRegistration} from './r10/current-contract-evolution.ts';
import {assignOwnership,type InventoryPolicy} from './r10/architecture-inventory.ts';
import {validateRenderingApi} from './engine-product/layered/rendering-api.ts';

const base='artifacts/reviews/2026-11-18-fixes/registrations';
mkdirSync(base,{recursive:true});
const output=mkdtempSync(base+'/controls-');
const sha=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
const json=(path:string)=>JSON.parse(readFileSync(path,'utf8'));
const precedingBytes=readFileSync(waterRegistration.precedingRegistration.path);
assert.equal(sha(precedingBytes),waterRegistration.precedingRegistration.sha256);
const preceding=JSON.parse(precedingBytes.toString());
const results:{name:string;details:unknown}[]=[];
let compared=0,mutations=0;
type WaterSchema={properties:{version:{enum:number[]};waveStrength:{maximum:number}};allOf:{then:{required:string[]}}[];additionalProperties:boolean};
type AuthoringSchema={properties:{water:WaterSchema;materials:{items:{properties:{water:WaterSchema}}}}};
const selectedWater=(value:unknown,model:boolean)=>{
  const schema=value as AuthoringSchema;
  return model?schema.properties.materials.items.properties.water:schema.properties.water;
};
for(const reviewed of waterRegistration.schemas){
  const row=register.schemas.find(r=>r.path===reviewed.path)!;
  const previous=preceding.schemas.find((r:{path:string})=>r.path===row.path);
  const current=readFileSync(row.path);
  assert.equal(sha(current),reviewed.currentSha256);
  assert.equal(previous.afterSha256,reviewed.previousSha256);
  const old=readFileSync(reviewed.previousSnapshot!);
  assert.equal(sha(old),reviewed.previousSha256,'Preceding schema is byte-exact, not just semantically reconstructed');
  assert.deepEqual(row.changes.slice(0,previous.changes.length),previous.changes,'Every preceding schema delta remains untouched');
  assert.deepEqual(row.changes.slice(previous.changes.length),reviewed.changes);
  assert(schemaPredecessor(row.path,current));
  const model=row.path.includes('model-recipe');
  const before=selectedWater(JSON.parse(old.toString()),model),after=selectedWater(JSON.parse(current.toString()),model);
  const ajv=new Ajv2020({strict:true,strictTypes:false,strictRequired:false,allErrors:true,strictNumbers:true});
  const oldValidator:(value:unknown)=>boolean=ajv.compile(before),validator:(value:unknown)=>boolean=ajv.compile(after);
  const v1={version:1,skyTexture:{resourceId:'image:sky'},waveScale:4,waveSpeed:1,waveStrength:.1,shoreNormal:[1,0],shoreOffset:0,foamWidth:1,foamStrength:.4,deepColor:[.1,.2,.3],shallowColor:[.2,.3,.4],reflectionStrength:.5};
  const v2={...v1,version:2,surfaceY:0,refractionStrength:.2,absorptionDistance:1,sceneReflectionStrength:.5};
  for(const fixture of [v1,v2]){
    const candidates:unknown[]=[fixture,{...fixture,extra:1},null,[],{},true];
    for(const key of Object.keys(fixture)){
      for(const value of [undefined,null,true,'',[],{},-100001,-1,0,1,100001,Infinity,NaN])candidates.push({...fixture,[key]:value});
      const missing={...fixture} as Record<string,unknown>;delete missing[key];candidates.push(missing);
    }
    // A changed version is the explicitly registered delta, not old-version behavior.
    for(const candidate of candidates){
      if(candidate&&typeof candidate==='object'&&'version' in candidate&&(candidate as {version:unknown}).version===3)continue;
      assert.equal(validator(candidate),oldValidator(candidate),row.path);compared++;
    }
  }
  const v3={...v2,version:3};
  assert(!oldValidator(v3));assert(validator(v3));
  for(const key of ['surfaceY','refractionStrength','absorptionDistance','sceneReflectionStrength']){
    const value={...v3} as Record<string,unknown>;delete value[key];assert(!validator(value));
  }
  assert(!validator({...v1,version:4}));assert(!validator({...v2,version:4}));
  assert(!validator({...v1,surfaceY:0}));
  for(const mutate of [
    (w:WaterSchema)=>w.properties.version.enum.push(4),
    (w:WaterSchema)=>w.allOf[0].then.required.pop(),
    (w:WaterSchema)=>{w.properties.waveStrength.maximum=2;},
    (w:WaterSchema)=>{w.additionalProperties=true;},
  ]){
    const value=JSON.parse(current.toString());mutate(selectedWater(value,model));
    const bytes=Buffer.from(JSON.stringify(value));
    assert.throws(()=>schemaPredecessor(row.path,bytes));
    const forged=structuredClone(row);forged.afterSha256=sha(bytes);
    assert.throws(()=>validateSchemaAgainstRegistration(row.path,bytes,forged),/Only the frozen, individually reviewed schema deltas/u);mutations++;
  }
  const forged=structuredClone(row),lastChange=forged.changes.at(-1)!;
  assert('before' in lastChange);lastChange.before={const:99};
  assert.throws(()=>validateSchemaAgainstRegistration(row.path,current,forged));mutations++;
  results.push({name:row.path,details:{oldHash:reviewed.previousSha256,newHash:reviewed.currentSha256,preservedChanges:previous.changes.length,addedExactChanges:reviewed.changes.length}});
}
for(const row of register.schemas.filter(r=>!waterRegistration.schemas.some(w=>w.path===r.path))){
  const original=preceding.schemas.find((r:{path:string})=>r.path===row.path);
  if(row.path==='schemas/rendering-features.schema.json'){
    const priorPath='artifacts/dewbrook-spring-3d/contract-before/rendering-features.schema.json';
    const priorBytes=readFileSync(priorPath);
    assert.equal(sha(priorBytes),original.afterSha256);
    validateSchemaAgainstRegistration(row.path,priorBytes,original);
    const current=readFileSync(row.path),added=JSON.parse(current.toString()).oneOf[3];
    assert.deepEqual({...row,reason:original.reason,afterSha256:original.afterSha256,changes:row.changes.slice(0,-1)},original);
    assert.deepEqual(row.changes.slice(-1),[{op:'add',path:'/oneOf/3',value:added}]);
    const oldMobile=JSON.parse(priorBytes.toString()).oneOf[1];
    assert.deepEqual(added,{...oldMobile,properties:{...oldMobile.properties,version:{const:'rendering-mobile3d/1'},tier:{const:'mobile3d'}}});
    validateSchemaAgainstRegistration(row.path,current,row);
  }else assert.deepEqual(row,original);
}
assert.deepEqual(register.typed,preceding.typed);assert.deepEqual(register.sdk,preceding.sdk);

const policy=json('docs/development/contracts/N11-RENDERING-PUBLIC-API.json');
assert.equal(sha(readFileSync(waterRegistration.rendering.previousSnapshot)),waterRegistration.rendering.previousSha256);
const oldPolicy=json(waterRegistration.rendering.previousSnapshot);
for(const [path,surface]of Object.entries(oldPolicy.surfaces)){
  const current=policy.surfaces[path];
  if(path==='crates/servers/rendering/src/lib.rs'){
    const added='pub fn mobile3d_capability_declaration() -> ai_game_core::capabilities::Declaration {';
    assert.deepEqual(current,[...(surface as string[]),added].sort());
  }else assert.deepEqual(current,surface);
}
assert.deepEqual(policy.privateModules,oldPolicy.privateModules);assert.deepEqual(policy.inspectionEntries,oldPolicy.inspectionEntries);
assert.deepEqual(Object.keys(policy.surfaces).filter(p=>!Object.hasOwn(oldPolicy.surfaces,p)),[waterRegistration.rendering.path]);
validateRenderingApi(policy);
const lib='crates/servers/rendering/src/lib.rs',libSource=readFileSync(lib,'utf8');
assert.match(libSource,/^mod waterline;$/mu);
assert.throws(()=>validateRenderingApi(policy,p=>p===lib?libSource.replace('mod waterline;','pub mod waterline;'):readFileSync(p,'utf8')),/Unreviewed Rendering public surface/u);
assert.throws(()=>validateRenderingApi(policy,p=>readFileSync(p,'utf8')+(p===waterRegistration.rendering.path?'\npub fn unchecked_port() {}':'')),/Unreviewed Rendering public surface/u);
results.push({name:'Rendering source registration',details:{oldDeclarationsPreserved:true,newPrivateModule:waterRegistration.rendering.path,negativeControls:2}});

const owner=json('docs/design/R10-ARCHITECTURE-OWNERSHIP.json') as InventoryPolicy;
assert.equal(sha(readFileSync(waterRegistration.ownership.previousSnapshot)),waterRegistration.ownership.previousSha256);
const oldOwner=json(waterRegistration.ownership.previousSnapshot) as InventoryPolicy;
assert.deepEqual(owner.rules.filter(r=>r.prefix!==waterRegistration.ownership.path),oldOwner.rules);
assert.equal(assignOwnership([waterRegistration.ownership.path],owner)[0]!.domain,'control');
const removed=structuredClone(owner);removed.rules=removed.rules.filter(r=>r.prefix!==waterRegistration.ownership.path);
assert.throws(()=>assignOwnership([waterRegistration.ownership.path],removed),/Unowned production file/u);
results.push({name:'Cold preview ownership',details:{oldRulesPreserved:true,missingRuleRejected:true}});
const report={status:'PASS',cases:results,oldVersionCases:compared,forgedSchemaControls:mutations,renderingMutationControls:2,ownershipMutationControls:1,scope:'Contract/source registration only; no new runtime/performance/platform qualification'};
writeFileSync(output+'/result.json',JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify({output,...report}));
