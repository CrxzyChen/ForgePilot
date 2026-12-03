import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import ts from 'typescript';
import {hashFile} from '../engine/evidence.ts';
const manifest=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
assert.equal(hashFile(manifest.candidate),manifest.sha256);
const config=ts.readConfigFile('tsconfig.json',p=>ts.sys.readFile(p));assert(!config.error);
const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,process.cwd());assert(!parsed.errors.length);
const host=ts.createCompilerHost(parsed.options),read=host.readFile.bind(host);
host.readFile=p=>resolve(p)===resolve(manifest.source)?readFileSync(manifest.candidate,'utf8'):read(p);
const program=ts.createProgram(parsed.fileNames,{...parsed.options,noEmit:true,incremental:false},host);
const errors=ts.getPreEmitDiagnostics(program);
if(errors.length){console.error(ts.formatDiagnosticsWithColorAndContext(errors,{getCanonicalFileName:p=>p,getCurrentDirectory:()=>process.cwd(),getNewLine:()=>"\n"}));process.exitCode=1;}
else console.log(JSON.stringify({status:'PASS',candidate:manifest.candidate,sha256:manifest.sha256,scope:'Current TypeScript project with only EngineViewport source overlaid'}));
