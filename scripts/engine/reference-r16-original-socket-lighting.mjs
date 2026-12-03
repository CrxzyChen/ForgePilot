import assert from 'node:assert/strict';
import { readFileSync,writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { sampleAnimationSocketCommand } from '../../studio/animation/animation-socket-command.ts';
import { retainedRustAssertions } from './rust-preservation.ts';

const read=path=>JSON.parse(readFileSync(path,'utf8'));
const contract=read(process.argv[2]),results=[];
const sampled=(root,args)=>sampleAnimationSocketCommand(args,path=>{
  const bytes=readFileSync(join(root,path));return {path,source:bytes.toString('utf8'),hash:createHash('sha256').update(bytes).digest('hex')};
});
const ik=read(contract.cases[2].fixture);
for(const item of ik.cases) assert.deepEqual(sampled(item.root,item.args).sockets,item.expected);
assert.equal(ik.cases.length,4);
results.push({id:contract.cases[2].id,cases:4,machineAndLayerWithAndWithoutRoot:true,socketMatricesExact:true});
const saved=read(contract.cases[3].fixture);
for(const [args,remote] of [[saved.args,saved.remote],[saved.layerArgs,saved.layered],[saved.rootLayerArgs,saved.rootLayerRemote]]) {
  assert(args&&remote);assert.deepEqual(sampled(saved.root,args).sockets,remote.sockets);
}
results.push({id:contract.cases[3].id,clipLayerAndRootLayerMatricesExact:true,rootLayerBranchPresent:true});
const machine=read(contract.cases[4].fixture);
assert.deepEqual(sampled(machine.root,machine.args).sockets,machine.remote.sockets);
results.push({id:contract.cases[4].id,machineRootMatricesExact:true});
const ids=new Set(contract.cases.map(c=>c.originalAssertionId)),preservation=retainedRustAssertions();
const proof=preservation.proof.filter(p=>ids.has(p.originId));assert.equal(proof.length,4);assert(proof.every(p=>p.beforeHash===p.afterHash));
assert(!proof.some(p=>p.originId===contract.cases[1].originalAssertionId));
const currentFullSourceCases=[{id:contract.cases[1].id,source:'crates/player/src/native_render_lighting_gpu_test.rs',
  sha256:createHash('sha256').update(readFileSync('crates/player/src/native_render_lighting_gpu_test.rs')).digest('hex'),
  historical677Proof:false,currentCompiledSourceBinding:true}];
writeFileSync(contract.referenceOutput,JSON.stringify({status:'PASS_CURRENT_PRIVATE_SOCKET_REFERENCE_ONLY',results,proof,
  currentFullSourceCases,originalTestIdentities:preservation.originalTests,retainedMacroAssertions:preservation.retainedMacroAssertions,
  historicalProjectSdkAdmission:false,scope:'Private CPU socket/IK/root-motion comparison and assertion preservation only. Lighting cases are unchanged original native pipeline tests; no public source admission or complete lighting/Studio qualification.'},null,2)+'\n',{flag:'wx'});
