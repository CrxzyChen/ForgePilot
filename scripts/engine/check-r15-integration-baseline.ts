import assert from 'node:assert/strict';
import {existsSync,mkdirSync,mkdtempSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {createControllerAttachmentProjectFixture} from './controller-attachment-project-fixture.ts';
import {inspectGameRuntimeSelection} from '../../studio/capabilities/runtime-support.ts';
import {runEngineGate} from './evidence.ts';
mkdirSync('artifacts/engine-functional/r15-integration-before',{recursive:true});
const output=mkdtempSync(resolve('artifacts/engine-functional/r15-integration-before/run-'));
const fixture=createControllerAttachmentProjectFixture(output);
await runEngineGate('R15','r15-render-animation/1','integration-before','BASELINE',[
 {id:'existing-controller-selection-is-collapsed-and-template-guidance-missing',run(){
  const actual=inspectGameRuntimeSelection(fixture.root);assert.equal(actual.problem,undefined);
  assert.equal(actual.animation,'native-scene-animation/2');
  const note=join(fixture.root,'.agents/skills/author-gameplay-feature/references/render-animation.md');
  assert.equal(existsSync(note),false);
  return {actualSelection:actual.animation,requiredSelection:'native-scene-animation/3',installedGuidance:false,scope:'Frozen observed integration defect, not functional or performance acceptance'};
 }}
],['scripts/engine/check-r15-integration-baseline.ts','docs/design/R15-INTEGRATION-CONTRACT.json','studio/capabilities/runtime-support.ts','studio/capabilities/game-sdk-description.ts','sdk/game-sdk/description.ts','templates/sdk/files/.agents/skills/author-gameplay-feature/SKILL.md'],()=>fixture.files);
