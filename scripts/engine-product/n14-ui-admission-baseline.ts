import {mkdtempSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {fontFixture} from './fonts/fixture.mjs';
import {prepareNativeUiAuthoringSource} from '../../studio/compiler/native-ui-authoring-source.ts';
const evidence=resolve('artifacts/engine-product/N14/04-ui-resources');
const root=mkdtempSync(resolve(evidence,'project-'));
fontFixture(root);
const draft=readFileSync(resolve(root,'ui/main.json'),'utf8');
let result:unknown;
try {await prepareNativeUiAuthoringSource(root,'ui/main.json',draft,createHash('sha256').update(draft).digest('hex'),{imageInspectorExecutable:resolve('target/debug/ai-game-player.exe')},()=>{},new AbortController().signal);result={status:'PASS'};}
catch(error){result={status:'FAIL',code:(error as {code?:string}).code,message:String(error)};}
writeFileSync(resolve(evidence,'catalog6-before.json'),JSON.stringify({root,result},null,2));
console.log(result);
