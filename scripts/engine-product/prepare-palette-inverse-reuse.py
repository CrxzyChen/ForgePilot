"""Freeze exact invocation-local inverse-validity reuse on already copied matrices."""
from pathlib import Path
import datetime,hashlib,json,shutil,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08';source=root/'studio/animation/native-controller-palette.ts'
out=Path(tempfile.mkdtemp(prefix='palette-inverse-reuse-candidate-',dir=base));snapshot=out/'before-native-controller-palette.ts'
shutil.copyfile(source,snapshot);code=source.read_bytes().decode('utf-8');edits=[]
def edit(a,b):
    global code
    assert code.count(a)==1,a
    code=code.replace(a,b);edits.append(dict(before=a,after=b))
edit('function matrix(value:unknown,validateInverseOnly=false):AnimationMatrix{',
     'function matrix(value:unknown,validateInverseOnly=false,validated?:AnimationMatrix):AnimationMatrix{')
edit("  if(validateInverseOnly)assertAnimationMatrixInverse(copy,'/matrix');else invertAnimationMatrix(copy);",
"""  if(validateInverseOnly){
    // The previous value is a successful private copy from this prepare call.
    // Input admission and copying above still run, including custom read order.
    let same=!!validated&&validated.length===16&&copy.length===16;
    if(same)for(let lane=0;lane<16;lane++)if(!Object.is(copy[lane],validated![lane])){same=false;break;}
    if(!same)assertAnimationMatrixInverse(copy,'/matrix');
  }else invertAnimationMatrix(copy);""")
edit('this.#groups[0]!.boneIds.map(id=>[id,matrix(pose.boneWorlds[id],true)])',
     'this.#groups[0]!.boneIds.map((id,index)=>[id,matrix(pose.boneWorlds[id],true,priorWorlds[0]![index])])')
candidate=out/'native-controller-palette.ts';candidate.write_bytes(code.encode('utf-8'))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
manifest=dict(source=str(source),sourceSha256=digest(source),snapshot=str(snapshot),candidate=str(candidate),candidateSha256=digest(candidate),edits=edits)
(base/'palette-inverse-reuse-candidate.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
basis=base/'studio-engine-profile-prepared-A8C4DQ/capture-L2uneC/demand-matrix-reuse-partial-analysis.json'
contract=dict(identity='n08-palette-inverse-reuse/1',status='FROZEN_BEFORE_LOCAL_EXECUTION',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),**manifest,basis=str(basis),
    method='Reuse only complete inverse validity of exact16-lane Object.is-equal private matrix already validated and successfully composed in this prepare invocation. Reuse existing priorWorlds[0] storage, no new retainedcache/API. All supplied array/shape/finite checks and spreadcopy/readorder retained. Changed or non16 copies take original fullinverse assertion. Coldpath/originalinversefunction untouched; no cross-invocation state.',
    diagnostic='Current baseline/candidate count actual inverse assertions and their nested walltime on32actor realfixture poses; instrumented modules only forwork/correctness. Separate uninstrumented bundles run fullprepare timings, including validation/copy/packing/report.',
    localGate='Original3200palette byte comparisons,16invalidposes,2getter/negativezero cases,40workframes,heldframe/detachment/failure recovery; add customsome/iterator/changinggetter/reentrantcall differential. Recorded1partand4part median fullprepare improvement >=10percent on21alternatingrounds after80warmcalls. Preserve all-changing overhead and anyfailure.',
    ordinaryGate='Only if locally eligible: original palette/controller/attachment regressions, Game/Scene pixels/pointer/idle/device/retirement, targetedtypes/lint. Adjacent original120input control andtwo candidates musteach<=100ms and<=control+5ms; thenproduction120and4200window afterexactpromotion. No installation/publication, noflicker settings unchanged.',
    qualification='NOT_RUN',sourceHashes={str(p):digest(p)for p in [source,snapshot,candidate,basis,root/'studio/engine-math/animation-math.ts',Path(__file__).resolve()]})
with(root/'docs/development/contracts/N08-PALETTE-INVERSE-REUSE.json').open('x',encoding='utf-8')as f:json.dump(contract,f,indent=2);f.write('\n')
print(json.dumps(dict(candidate=str(candidate),sha256=digest(candidate))))
