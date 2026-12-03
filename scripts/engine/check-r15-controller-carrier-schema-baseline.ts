import assert from 'node:assert/strict';
import {Ajv2020} from 'ajv/dist/2020.js';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {createControllerProjectFixture} from './controller-project-fixture.ts';
import {NativeProjectSession} from '../../studio/workspace/project-session-service.ts';
import {nativeRuntimeEvidenceSources} from '../r10/native-runtime-sources.ts';
import {runEngineGate} from './evidence.ts';
const schema=JSON.parse(readFileSync('schemas/runtime-projection.schema.json','utf8')),ajv=new Ajv2020({strict:false,allErrors:true});ajv.addSchema(schema);
const validate=ajv.compile({$ref:schema.$id+'#/$defs/RenderSnapshot'}),runtime=resolve('target/debug/game-runtime.exe');
mkdirSync('artifacts/engine-functional/r15-controller-carrier-schema-baseline',{recursive:true});
const out=mkdtempSync(resolve('artifacts/engine-functional/r15-controller-carrier-schema-baseline/run-')),files:string[]=[];
await runEngineGate('R15','r15-render-animation/1','controller-carrier-schema-baseline','BASELINE',[
  {id:'actual-source7-controller-host-frame-existing1_9-carrier-rejected-by-projection-schema',async run(){
    const f=createControllerProjectFixture(out),host=await NativeProjectSession.open(f.root,runtime,{render:true});
    try{const frame=host.renderSnapshot(1,0)!;assert(frame.payload.controller);assert.equal(validate(frame),false);
      const raw=join(out,'actual-schema-rejection.json');writeFileSync(raw,JSON.stringify({frame,errors:validate.errors},null,2));files.push(raw);
      const carriers=validate.errors!.filter(e=>e.keyword==='additionalProperties'&&(e.params as any).additionalProperty==='animation');
      assert.equal(carriers.length,128);
      assert(validate.errors!.every(e=>carriers.includes(e)||e.keyword==='unevaluatedProperties'));
      return{raw,actualAnimatedDrawables:128,controllerSection:'VALID',existingCarrierSchema:'MISSING',formalAcceptance:'NOT_RUN'};
    }finally{await host.close();}
  }}
],['scripts/engine/check-r15-controller-carrier-schema-baseline.ts','scripts/engine/controller-project-fixture.ts','scripts/engine/controller-project-resource-fixture.ts',
  'schemas/runtime-projection.schema.json','docs/design/R15-SELECTED-ANIMATION-CARRIER-SCHEMA-CONTRACT.json',runtime,...nativeRuntimeEvidenceSources()],()=>files);
