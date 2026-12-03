import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import ts from 'typescript';
const root = process.cwd(), base = resolve('artifacts/engine-functional/r17-typescript-loader'); mkdirSync(base,{recursive:true}); const out=mkdtempSync(join(base,'prepared-'));
const paths=['studio/workspace/game-script-dependencies.ts','studio/workspace/studio-language-service.ts','studio/compiler/native-module-compiler.ts','studio/capabilities/installed-sdk-contract-test.ts'];
const config=ts.readConfigFile('tsconfig.json',ts.sys.readFile); const parsed=ts.parseJsonConfigFileContent(config.config,ts.sys,root); const program=ts.createProgram(paths,{...parsed.options,incremental:false,noEmit:true}); const checker=program.getTypeChecker();
const sha=p=>createHash('sha256').update(readFileSync(p)).digest('hex'); const changes=[];
for(const path of paths){
 const file=program.getSourceFile(path),text=file.text, declaration=file.statements.find(n=>ts.isImportDeclaration(n)&&n.moduleSpecifier.text==='typescript'); assert(declaration?.importClause?.name?.text==='ts');
 const symbol=checker.getSymbolAtLocation(declaration.importClause.name), edits=[];
 const visit=node=>{ if(ts.isIdentifier(node)&&node!==declaration.importClause.name&&checker.getSymbolAtLocation(node)===symbol){ let parent=node.parent, type=false; while(parent&&!ts.isStatement(parent)){if(ts.isTypeNode(parent)){type=true;break;} parent=parent.parent;} if(!type)edits.push({start:node.getStart(file),end:node.end,text:'installedTs'}); } ts.forEachChild(node,visit); };visit(file);
 let helper=relative(dirname(resolve(path)),resolve('studio/compiler/installed-typescript.ts')).replaceAll('\\','/');if(!helper.startsWith('.'))helper='./'+helper;
 const newline=text.includes('\r\n')?'\r\n':'\n'; edits.push({start:declaration.getStart(file),end:declaration.end,text:`import type ts from 'typescript';${newline}import { installedTypeScript as installedTs } from '${helper}';`});
 let candidate=text; for(const e of edits.sort((a,b)=>b.start-a.start))candidate=candidate.slice(0,e.start)+e.text+candidate.slice(e.end);
 const before=join(out,'before',path),after=join(out,'candidate',path);mkdirSync(dirname(before),{recursive:true});mkdirSync(dirname(after),{recursive:true});writeFileSync(before,text);writeFileSync(after,candidate);assert.equal(sha(before),sha(path));changes.push({path,beforeSha256:sha(path),beforeSnapshot:before,candidate:after,candidateSha256:sha(after),valueReferences:edits.length-1});
}
const preparation={identity:'r17-installed-typescript-cjs-preparation/1',changes,diagnostic:'artifacts/engine-functional/r17-proposal-worker-cpu/run-fKM9jY/report.json',diagnosticSha256:sha('artifacts/engine-functional/r17-proposal-worker-cpu/run-fKM9jY/report.json'),semantics:'Same installed/pinned TypeScript CommonJS package object, loaded once through Node createRequire. Existing type namespace remains erased. No capability, version, validation, diagnostic or process isolation change.',productModified:false,qualification:'NOT_RUN',formalAdmission:false};writeFileSync(join(out,'preparation.json'),JSON.stringify(preparation,null,2)+'\n');console.log(JSON.stringify({preparation:join(out,'preparation.json'),changes:changes.map(c=>({path:c.path,valueReferences:c.valueReferences})),productModified:false}));
