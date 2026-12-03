"""Artifact-only private owner proof; never trust caller freeze or exposed wire storage."""
from pathlib import Path
import datetime,hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
out=Path(tempfile.mkdtemp(prefix='palette-owned-admission-candidate-',dir=base))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
edits={
'studio/resource-validation/native-controller-number-admission.ts':[
 ('export function materializePresentationControllerNumbers(wire:NativeControllerWire):NativeAnimationPoseObservation {',
  'export function materializePresentationControllerNumbers(wire:NativeControllerWire,onMatrix?:(matrix:readonly number[])=>void):NativeAnimationPoseObservation {'),
 ('  return Object.freeze(result);','  const frozen=Object.freeze(result);if(count===16)onMatrix?.(frozen);return frozen;')],
'studio/resource-validation/native-controller-render.ts':[
 ('const encodedPackets = new WeakMap<ControllerPacket,NativeControllerWire>();',
  '''const encodedPackets = new WeakMap<ControllerPacket,NativeControllerWire>();
// Only the private admitted wire materializer receives this registration callback.
// The exported predicate cannot mint proof; caller arrays and copies never qualify.
const presentationMatrices=new WeakSet<readonly number[]>();
const rememberPresentationMatrix=(matrix:readonly number[]):void=>{presentationMatrices.add(matrix);};
export function isOwnedPresentationControllerMatrix(value:unknown):value is readonly number[]{
  return !!value&&typeof value==='object'&&presentationMatrices.has(value as readonly number[]);
}'''),
 ('actors??=materializePresentationControllerNumbers(wire).actors','actors??=materializePresentationControllerNumbers(wire,rememberPresentationMatrix).actors')],
'studio/animation/native-controller-palette.ts':[
 ("import type {AnimationSkin} from '../contracts/animation-source.ts';",
  "import type {AnimationSkin} from '../contracts/animation-source.ts';\nimport {isOwnedPresentationControllerMatrix} from '../resource-validation/native-controller-render.ts';"),
 ('function matrix(value:unknown,validateInverseOnly=false):AnimationMatrix{',
  '''function matrix(value:unknown,validateInverseOnly=false):AnimationMatrix{
  if(validateInverseOnly&&isOwnedPresentationControllerMatrix(value)){
    // Finite/affine lanes belong to the detached, fully admitted private wire.
    // Keep the mutable copy and full inverse/conditioning/overflow validation.
    const copy=[...value] as AnimationMatrix;assertAnimationMatrixInverse(copy,'/matrix');return copy;
  }''')]}
sources={}
for relative,changes in edits.items():
    p=root/relative;code=p.read_bytes().decode('utf-8');snapshot=out/('before-'+p.name);snapshot.write_bytes(p.read_bytes())
    for a,b in changes:
        assert code.count(a)==1,(relative,a)
        code=code.replace(a,b)
    candidate=out/p.name;candidate.write_bytes(code.encode('utf-8'))
    sources[relative]=dict(source=str(p),sourceSha256=digest(p),snapshot=str(snapshot),candidate=str(candidate),candidateSha256=digest(candidate),edits=changes)
spec=dict(identity='n08-palette-owned-admission/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status='FROZEN_BEFORE_EXECUTION',sources=sources,
    basis=str(root/'artifacts/engine-functional/N08/palette-owned-stages/run-A3x6A0/result.json'),
    method='Private packet owner registers only frozen16lane arrays made from its detached fully admitted wire. WeakSet predicate is read-only; pure materializer and raw/frozen caller arrays cannot grant proof. Skip repeated finite scan only. Keep spreadcopy and complete original inverse assertion. Raw/canonical-owned paths retain original validation/readorder.',
    localGate='Exact palette bytes and errors for recorded/allchanging/generic/custom/invalid/inverseoverflow inputs; ownership forgery/mutablewire/transfer/detachment and oldframe isolation. At least10percent median full first-read palette preparation improvement in both1and4part cases over21alternating rounds; report admitted-fullpipeline and generic overhead separately. No retries of failed timing.',
    ordinaryGate='Only locally eligible candidate may enter isolated ordinary Studio trial with source-bound types/architecture/lifecycle/visual checks, unchangedRAF/barrier/noflicker, adjacentcontrol andtwo120inputcandidates, then current-source120input and4200callback production evidence before qualification.',
    qualification='NOT_RUN',sourceHashes={})
for row in sources.values():
    for key in ['source','snapshot','candidate']:spec['sourceHashes'][row[key]]=digest(row[key])
for p in [Path(__file__).resolve(),Path(spec['basis'])]:spec['sourceHashes'][str(p)]=digest(p)
contract=root/'docs/development/contracts/N08-PALETTE-OWNED-ADMISSION.json'
with contract.open('x',encoding='utf-8')as f:json.dump(spec,f,indent=2);f.write('\n')
(base/'palette-owned-admission-candidate.json').write_text(json.dumps(spec,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(contract=str(contract),candidateDirectory=str(out))))
