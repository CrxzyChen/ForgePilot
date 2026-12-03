import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import ts from 'typescript';
import {hashFile} from '../engine/evidence.ts';
const manifest=JSON.parse(readFileSync(resolve(process.argv[2]),'utf8'));
const map=new Map(manifest.sources.map(r=>{assert.equal(hashFile(r.path),r.originalSha256);assert.equal(hashFile(r.candidate),r.sha256);return[resolve(r.path),r.candidate];}));
const config=ts.readConfigFile('tsconfig.json',p=>ts.sys.readFile(p));assert(!config.error);
const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,process.cwd());assert(!parsed.errors.length);
const host=ts.createCompilerHost(parsed.options),read=host.readFile.bind(host);
host.readFile=p=>map.has(resolve(p))?readFileSync(map.get(resolve(p)),'utf8'):read(p);
const errors=ts.getPreEmitDiagnostics(ts.createProgram(parsed.fileNames,{...parsed.options,noEmit:true,incremental:false},host));
if(errors.length){console.error(ts.formatDiagnosticsWithColorAndContext(errors,{getCanonicalFileName:p=>p,getCurrentDirectory:()=>process.cwd(),getNewLine:()=>"\n"}));process.exitCode=1;}
else console.log(JSON.stringify({status:'PASS',sources:manifest.sources,scope:'Full current TS project with the isolated shadow overlap overlay'}));
