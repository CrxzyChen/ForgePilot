import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';
import { captureChangeSetSource, fingerprintChangeSetSourceAsync } from '../../studio/workspace/changesets/source-snapshot.ts';
import { runEngineGate } from './evidence.ts';
const base=resolve('artifacts/engine-functional/r17-source-link-order');mkdirSync(base,{recursive:true});const out=mkdtempSync(join(base,'run-')),root=join(out,'project');mkdirSync(root);symlinkSync(join(out,'missing-owned-target'),join(root,'dangling-junction'),'junction');
const deps=await build({entryPoints:[process.argv[1]!],bundle:true,platform:'node',format:'esm',packages:'external',write:false,metafile:true,logLevel:'silent'});
await runEngineGate('R17','r17-studio-ai-delivery/1','P88-01-source-link-order',process.argv.includes('--baseline')?'BASELINE':'DANGLING_LINK_KIND_REJECTION_BEFORE_REALPATH',[{id:'dangling-junction-is-structured-unavailable',async run(){assert.throws(()=>captureChangeSetSource(root),{code:'CHANGESET_SOURCE_KIND_UNSUPPORTED'});await assert.rejects(()=>fingerprintChangeSetSourceAsync(root),{code:'CHANGESET_SOURCE_KIND_UNSUPPORTED'});return{directAndAsyncRejected:true,targetWasNotCreated:true};}}],[process.argv[1]!,'docs/design/R17-CHANGESET-SOURCE-CONTRACT-v1.json',...Object.keys(deps.metafile!.inputs)]);
