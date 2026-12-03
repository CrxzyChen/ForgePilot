"""Freeze a new two-slot numeric-value candidate, separate from rejected token maps."""
from pathlib import Path
import datetime,hashlib,json,shutil,tempfile
root=Path.cwd();base=root/'artifacts/engine-product/N08'
source=root/'studio/electron/renderer/studio-presentation-numeric-cache.ts'
out=Path(tempfile.mkdtemp(prefix='adjacent-frustum-products-candidate-',dir=base))
snapshot=out/'before-studio-presentation-numeric-cache.ts';shutil.copyfile(source,snapshot)
basis=base/'studio-engine-profile-prepared-A8C4DQ/capture-L2uneC/demand-matrix-reuse-partial-analysis.json'
measured=json.loads(basis.read_text(encoding='utf-8'))
assert measured['fullWindowStatus']=='FAIL'and measured['potentialReuseFraction']==.75
assert measured['totals']['demand-product-distinct']==[4992,4992]
text=source.read_bytes().decode('utf-8');at=text.index('export class StudioPresentationFrustumCache{')
prefix=text[:at];code=text[at:];edits=[]
def edit(a,b):
    global code
    assert code.count(a)==1,a
    code=code.replace(a,b);edits.append(dict(before=a,after=b))
edit('export class StudioPresentationFrustumCache{','export class StudioPresentationFrustumCache{\n  private readonly adjacentProducts:Array<{projection:object;model:Float32Array;product:Float32Array}>=[];')
edit('constructor(multiply?:(left:Float32Array,right:Float32Array)=>Float32Array){this.multiply=multiply;}',
     'constructor(multiply?:(left:Float32Array,right:Float32Array)=>Float32Array,private readonly reuseAdjacentProducts=false){this.multiply=multiply;}')
edit('begin(){this.visit={};this.prepared=0;this.reused=0;}','begin(){this.adjacentProducts.length=0;this.visit={};this.prepared=0;this.reused=0;}')
old='    const visible=conservativeFrustumVisible(bounds,this.multiply(left.slice(),right.slice()),depth,outline);this.prepared++;'
new="""    // Opt-in pure multiplication only. Keep at most the latest exact numeric
    // model for each of two projection identities; never retain caller scratch.
    const slot=this.reuseAdjacentProducts
      ?this.adjacentProducts[0]?.projection===projection?0:this.adjacentProducts[1]?.projection===projection?1:-1:-1;
    const prior=slot<0?undefined:this.adjacentProducts[slot];let reusable=!!prior;
    if(prior)for(let lane=0;lane<16;lane++)if(!Object.is(prior.model[lane],right[lane])){reusable=false;break;}
    const product=reusable?prior!.product:this.multiply(left.slice(),right.slice());
    const visible=conservativeFrustumVisible(bounds,product,depth,outline);this.prepared++;
    if(this.reuseAdjacentProducts&&!reusable){
      const count=this.adjacentProducts.length+(prior?0:1);
      if(count<=2&&this.bytes+512+count*512<=4*1024*1024){
        const owned={projection,model:right.slice(),product:product.slice()};
        if(slot<0)this.adjacentProducts.push(owned);else this.adjacentProducts[slot]=owned;
      }
    }"""
edit(old,new)
assert code.count('next+512<=4*1024*1024')==2
code=code.replace('next+512<=4*1024*1024','next+512+this.adjacentProducts.length*512<=4*1024*1024')
edits.append(dict(before='next+512<=4*1024*1024',after='next+512+this.adjacentProducts.length*512<=4*1024*1024',occurrences=2))
edit('cancelFrame(){this.visit={};}','cancelFrame(){this.adjacentProducts.length=0;this.visit={};}')
edit('finish(){for(const[key,row]of this.rows)','finish(){this.adjacentProducts.length=0;for(const[key,row]of this.rows)')
edit('clear(){this.rows.clear();','clear(){this.adjacentProducts.length=0;this.rows.clear();')
edit('retainedBytesEstimate:this.bytes+this.projections.size*256','retainedBytesEstimate:this.bytes+this.projections.size*256+this.adjacentProducts.length*512')
candidate=out/'studio-presentation-numeric-cache.ts';candidate.write_bytes((prefix+code).encode('utf-8'))
digest=lambda p:hashlib.sha256(p.read_bytes()).hexdigest()
manifest=dict(source=str(source),sourceSha256=digest(source),snapshot=str(snapshot),
    candidate=str(candidate),candidateSha256=digest(candidate),edits=edits,basis=str(basis))
(out/'candidate.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
(base/'adjacent-frustum-products-candidate.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf-8')
contract=dict(identity='n08-adjacent-frustum-products/1',status='FROZEN_BEFORE_LOCAL_EXECUTION',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),source=str(source),sourceSha256=digest(source),
    snapshot=str(snapshot),candidate=str(candidate),candidateSha256=digest(candidate),basis=str(basis),
    census=str(base/'input-capture-page-prepared-w23kUM/capture-81jdXW/result.json'),
    method='Pure-multiply opt-in, exactly two transient projection slots, Object.is sixteen model lanes across different private model identities. Unlike rejected same-token map, no 4096-entry map; charge512Bper live slot within original4MiBtotal. Clear onbegin/finish/cancel/clear. Bounds/depth/outline/overflow oracle reruns on every original visibility miss; generic callback behavior unchanged. Production untouched.',
    basisLimit='Current sealed prefix establishes4992/6656exact numeric opportunities, but containing long window FAIL atTick756overload; no current long-window acceptance inferred.',
    localGate='Original13error/output differentials, generic mutating callback, frame/capacity/retirement controls plus distinct-token equality, signedzero, two-slot capacity, cancelled-frame and returned-product isolation. Full1024static+128animated visibility pass,24exactframes,96warmframes,21alternatingrounds. >=10percent median full-work reduction required before ordinary trial.',
    ordinaryGate='Only if locally eligible: current original regressions/types/lint, Game/Scene pixels/idle/pointer/resize/device/retirement; original120input adjacent control and two candidates each <=100ms and <=control+5ms, then current production4200window. Reject without retesting for green.',
    qualification='NOT_RUN',sourceHashes={str(p):digest(p)for p in [Path(__file__).resolve(),basis,candidate,snapshot,out/'candidate.json']})
with (root/'docs/development/contracts/N08-ADJACENT-FRUSTUM-PRODUCTS.json').open('x',encoding='utf-8')as f:json.dump(contract,f,indent=2);f.write('\n')
print(json.dumps(dict(candidate=str(candidate),sha256=digest(candidate))))
