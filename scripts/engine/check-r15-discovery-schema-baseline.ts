import assert from 'node:assert/strict';
import {mkdirSync,mkdtempSync} from 'node:fs';
import {resolve} from 'node:path';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {describeRuntimeSdk} from '../../studio/capabilities/game-sdk-description.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-discovery-schema-before',{recursive:true});
const fixture=createControllerAttachmentProjectFixture(mkdtempSync(resolve('artifacts/engine-functional/r15-discovery-schema-before/run-')));
await runEngineGate('R15','r15-render-animation/1','discovery-schema-before','BASELINE',[{id:'actual-project9-description-schema-rejection',run(){assert.throws(()=>describeRuntimeSdk(fixture.root),{code:'NATIVE_SDK_DESCRIPTION_INVALID'});return{code:'NATIVE_SDK_DESCRIPTION_INVALID',requiredManifest:'game-project/9',scope:'Observed schema-admission defect, not SDK execution or performance'};}}],['scripts/engine/check-r15-discovery-schema-baseline.ts','schemas/game-sdk-description.schema.json','studio/capabilities/game-sdk-description.ts','studio/capabilities/runtime-support.ts','docs/design/R15-INTEGRATION-CONTRACT.json'],()=>fixture.files);
