"""Audit the private header candidate before any product adoption."""
import hashlib,json,sys
from pathlib import Path
from PIL import Image
ROOT=Path(__file__).resolve().parents[2];BASE=Path(sys.argv[1]).resolve();W=BASE/'workbench-v2'
read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):
    with Path(p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
failure=read(BASE/'audit-v1-syntax-failure.json');assert failure['status']=='FAIL_BEFORE_AUDIT_NO_ACTORS'and sha(failure['script'])==failure['scriptSha256']
spec=read(BASE/'contract.json');work=read(W/'contract.json');receipt=read(W/'collection-receipt.json');gate=read(receipt['receipt'])
assert gate['status']=='PASS'and not gate['changedInputs']and not gate['skips']and len(gate['cases'])==2 and all(c['status']=='PASS'for c in gate['cases'])
hashes=gate['hashes']|gate['artifactHashes']
for p,h in hashes.items():assert sha(p)==h,p
assert sha(spec['source'])==spec['beforeSha256']and read(spec['preservedInitialDriverFailure'])['status']=='FAIL'
for mode in ['baseline','candidate']:
    r=read(BASE/mode/'result.json');assert r['status']=='PASS'and len(r['cases'])==4 and all(c['status']=='PASS'for c in r['cases'])
    count=next(c['details']for c in r['cases']if c['id']=='fixed5000-snapshot-pairs-deep-clone-count');assert count['pairs']==5000 and count['deepCloneCalls']==(10000 if mode=='baseline'else 0)
    assert r['projectVersion']=='game-project/10'and r['installedGameSdk']=='2.0.0-preview.10'and r['productChanged']is False
    hashes[str(BASE/mode/'result.json')]=sha(BASE/mode/'result.json')
source=Path(spec['source']).read_text(encoding='utf8');candidate=(BASE/'candidate-product.ts').read_text(encoding='utf8');expected=source
for e in spec['edits']:
    assert expected.count(e['before'])==1;expected=expected.replace(e['before'],e['after'])
assert candidate==expected
public=lambda s:s[s.index('  get identity()'):s.index('  get renderDiagnostic()')]
assert public(candidate)==public(source)
restored=Path(work['probe']).read_text(encoding='utf8')
for e in reversed(work['probeEdits']):
    assert restored.count(e['after'])==1;restored=restored.replace(e['after'],e['before'])
assert restored==Path(work['originalProbe']).read_text(encoding='utf8')
build=read(W/'build-admission.json');assert build['status']=='PASS'and build['mappedMainSources']==705 and build['differences']==[spec['source'].replace('\\','/').lower()]
process=read(W/'process.json');raw=read(W/'workbench-result.json');assert process['exit']==0 and not process['timedOut']and raw['status']=='PASS'and not raw['errors']
cycles=read(W/'cycles.json');assert len(cycles)==3
for i,c in enumerate(cycles):
    assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120 and c['committedTicks']==c['lastTick']-c['firstTick']>=120
    assert len({f['captureSha256']for f in c['frames']})==120
    assert c['audioReady']['decodes']==4 and c['audioReady']['resourceRequests']==(i+1)*4 and c['audioReady']['wavHashes']==(i+1)*8
    assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32 and c['audioClosed']['contexts']==[]and c['audioClosed']['liveCursors']==0
    assert c['retiredObserver']==dict(width=0,height=0)and c['closeMs']<=2000
    before=[p for p in c['beforeCloseTree']['processes']if p['name']in['game-runtime.exe','ui-runtime-v2.exe']];assert len(before)>=2
    assert not[p for p in c['afterCloseTree']['processes']if p['name']in['game-runtime.exe','ui-runtime-v2.exe','studio-host-clock.exe']]
reference=ROOT/'artifacts/engine-functional/r16-current-renderer-boundaries/prepared-9ifn3vea/actor'
pixels=[]
for dpi in [1,1.5,2]:
    paths=[W/f'capture-pair-{dpi}-cdp.png',W/f'capture-pair-{dpi}-electron.png',reference/f'capture-pair-{dpi}-cdp.png']
    values=[]
    for p in paths:
        with Image.open(p)as image:assert image.size==(200*dpi,24*dpi);values.append(image.convert('RGBA').tobytes())
        hashes[str(p)]=sha(p)
    assert values[0]==values[1]==values[2]
    pixels.append(dict(dpi=dpi,rgbaSha256=hashlib.sha256(values[0]).hexdigest()))
hashes[str(Path(__file__).resolve())]=sha(__file__);hashes[str(W/'collection-receipt.json')]=sha(W/'collection-receipt.json');hashes[str(Path(receipt['receipt']).resolve())]=sha(receipt['receipt'])
hashes[str(BASE/'audit-v1-syntax-failure.json')]=sha(BASE/'audit-v1-syntax-failure.json');hashes[failure['script']]=failure['scriptSha256']
result=dict(identity='r16-private-host-header-audit/2',status='PASS_PRIVATE_HEADER_CANDIDATE_ONLY',cases=[dict(id=k,status='PASS')for k in['immutable-current-source-fixture-build-and-private-host-bindings','two-actual-host-four-case-arms-and-deep-clone-counts','exact-three-source-edits-public-copy-and-original-probe-preserved','full705-module-build-with-one-exact-candidate-source','all-three-original-Workbench-120frame32voice-DPI-retirements','three-static-within-parent-and-three-current-cross-parent-row-pixels']],
    baselineDeepCloneCalls=10000,candidateDeepCloneCalls=0,snapshotPairsPerArm=5000,actualHostSemanticCases=8,actualWorkbenchCycles=3,frames=360,ticks=sum(c['committedTicks']for c in cycles),audioPairs=96,processBoundaries=7,staticRowPixels=pixels,hashes=hashes,
    productChanged=False,qualification='NOT_RUN',memoryLeakRootCause='UNRESOLVED',formalAdmission=False,
    scope='Fixed small-observation header work only. Ordinary Worker presentation uses empty component lists; not full-world copying. Micro times are descriptive and not six-parent cumulative allocation,CPU,retained memory/RSS or full R16 qualification. All original failures retained.')
with(BASE/'audit-v2-result.json').open('x',encoding='utf8')as f:json.dump(result,f,indent=2)
print(json.dumps(dict(status=result['status'],cases=6,bindings=len(hashes),ticks=result['ticks'],baselineClones=10000,candidateClones=0,productChanged=False,qualification='NOT_RUN')))
