"""Share the exact comparison with existing group-zero product reuse; preserve rejected variant."""
from pathlib import Path
import datetime,hashlib,json,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
spec=json.loads((root/'docs/development/contracts/N08-PALETTE-INVERSE-REUSE.json').read_text(encoding='utf-8'))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert digest(spec['candidate'])==spec['candidateSha256']and digest(spec['source'])==spec['sourceSha256']
code=Path(spec['candidate']).read_bytes().decode('utf-8');edits=[]
def edit(a,b):
    global code
    assert code.count(a)==1,a
    code=code.replace(a,b);edits.append(dict(before=a,after=b))
edit('validated?:AnimationMatrix):AnimationMatrix{','validated?:AnimationMatrix,inverseProof?:Uint8Array,index=0):AnimationMatrix{')
edit("    if(!same)assertAnimationMatrixInverse(copy,'/matrix');","    if(!same)assertAnimationMatrixInverse(copy,'/matrix');\n    if(inverseProof)inverseProof[index]=same?1:0;")
edit('    const first=new Float64Array(16),second=new Float64Array(16);',
     '    const first=new Float64Array(16),second=new Float64Array(16),inverseProof=new Uint8Array(16);')
edit('matrix(pose.boneWorlds[id],true,priorWorlds[0]![index])','matrix(pose.boneWorlds[id],true,priorWorlds[0]![index],inverseProof,index)')
edit('if(prior&&world.every((value,lane)=>Object.is(value,prior[lane]))){',
     'if(prior&&(groupIndex===0&&world.length===16&&prior.length===16?inverseProof[i]===1:world.every((value,lane)=>Object.is(value,prior[lane])))){')
out=Path(tempfile.mkdtemp(prefix='palette-inverse-joint-proof-candidate-',dir=base));candidate=out/'native-controller-palette.ts';candidate.write_bytes(code.encode('utf-8'))
manifest=dict(source=spec['source'],sourceSha256=spec['sourceSha256'],snapshot=spec['snapshot'],candidate=str(candidate),candidateSha256=digest(candidate),
    previousCandidate=spec['candidate'],previousCandidateSha256=spec['candidateSha256'],edits=edits)
(base/'palette-inverse-joint-proof-candidate.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
spec.update(identity='n08-palette-inverse-joint-proof/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    candidate=str(candidate),candidateSha256=digest(candidate),firstCandidateGate='artifacts/engine-functional/N08/palette-inverse-reuse/run-lsPwtR/result.json',
    method=spec['method']+' New variant shares the same exact comparison with existing group-zero product reuse via16invocation-local byte flags. No second16-lane equality walk for ordinary16-lane group-zero inputs. Other groups and non16custom-iterator copies retain original every comparison. Flags fully written during complete world admission; anyfailure discards call.',
    localGate=spec['localGate'].replace('add customsome/iterator/changinggetter/reentrantcall differential','add14customsome/iterator/changinggetter/reentrantcall/oversized-copy differentials and3frames of4incompatible skin groups'))
spec['sourceHashes'].update({str(p):digest(p)for p in [candidate,Path(__file__).resolve(),root/spec['firstCandidateGate']]})
with(root/'docs/development/contracts/N08-PALETTE-INVERSE-JOINT-PROOF.json').open('x',encoding='utf-8')as f:json.dump(spec,f,indent=2);f.write('\n')
print(json.dumps(manifest))
