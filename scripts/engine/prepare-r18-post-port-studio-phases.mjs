import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {hashFile} from './evidence.ts';

const parent=resolve('scripts/engine/prepare-r18-post-reuse-studio-phases.mjs');
let code=readFileSync(parent,'utf8');
const base=resolve('artifacts/engine-functional/r18-post-port-studio-phases');mkdirSync(base,{recursive:true});
const out=mkdtempSync(join(base,'generator-'));
const initialImport="import {hashFile} from './evidence.ts';";
assert(code.startsWith("import assert from 'node:assert/strict';"));
assert(code.indexOf(initialImport)<500);
code=code.replace(initialImport,'import {hashFile} from '+JSON.stringify(pathToFileURL(resolve('scripts/engine/evidence.ts')).href)+';');
const replacements=[
 ['r18-post-reuse-studio-phases','r18-post-port-studio-phases'],
 ['R18-POST-REUSE-STUDIO-PHASES-v1.json','R18-POST-PORT-STUDIO-PHASES-v1.json'],
 ['r18-post-reuse-studio-phase-diagnostic/1','r18-post-port-studio-phase-diagnostic/1'],
];
for(const [before,after]of replacements){assert(code.includes(before));code=code.replaceAll(before,after);}
const driver=join(out,'prepare.mjs');writeFileSync(driver,code);
writeFileSync(join(out,'generation.json'),JSON.stringify({parent,parentSha256:hashFile(parent),generator:resolve(process.argv[1]),generatorSha256:hashFile(process.argv[1]),driver,driverSha256:hashFile(driver),replacements,originalAssertionsPreserved:true},null,2));
execFileSync(process.execPath,[driver],{stdio:'inherit',windowsHide:true});
