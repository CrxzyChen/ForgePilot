"""Audit completed mixed lifecycle evidence without turning RSS failure into PASS."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
from PIL import Image

base=Path('artifacts/engine-functional/r16-safe-copy-plan-workbench-evidence')
base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base)).resolve()
gate_path=Path(sys.argv[1]);gate=json.loads(gate_path.read_text())
root=Path(gate['cases'][0]['details']['receipt']).parent
inputs=[Path(__file__),gate_path];cases=[]
spec=json.loads((root/'specialization.json').read_text(encoding='utf8'));count=spec['count'];assert count in [6,30]
def read(p):return json.loads(Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def check(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception as e:cases.append({'id':name,'status':'FAIL','error':repr(e)})
cycles=read(root/'cycles.json');growth=[]
def closure():
    assert not gate['changedInputs'] and not gate['skips']
    assert gate['cases'][0]['status']=='PASS'
    for p,h in (gate['hashes']|gate['artifactHashes']).items():assert sha(p)==h,p
    contract=read('docs/testing/R16-UI-AUDIO-CYCLE-MEASUREMENT.json');assert contract['identity']=='r16-ui-audio-cycle-measurement/3'
    result=read(root/'workbench-result.json');assert result['status']=='PASS' and result['cycles']==count and not result['errors']
    return {'source':'Isolated candidate preload with current original Workbench build','cycles':count,'qualification':'NOT_INFERRED'}
check('current-source-build-contract-and-raw-closure',closure)

def substitutions():
    assert spec['productChange'] is False
    for source_key, source_hash, dest_key, dest_hash, edits_key in [
        ('originalPath','originalSha256','candidateProbe','candidateProbeSha256','probeEdits'),
        ('relayPath','relaySha256','candidatePath','candidateSha256','moduleEdits')]:
        source=Path(spec[source_key]);dest=Path(spec[dest_key]);inputs.extend([source,dest])
        assert sha(source)==spec[source_hash] and sha(dest)==spec[dest_hash]
        text=source.read_bytes().decode('utf8')
        for edit in spec[edits_key]:
            assert text.count(edit['before'])==1
            text=text.replace(edit['before'],edit['after'],1)
        assert text==dest.read_bytes().decode('utf8')
    candidate=Path(spec['candidatePath']).read_text(encoding='utf8')
    mapping=read(root/'app/dist/electron/preload/preload.cjs.map')
    assert [text for name,text in zip(mapping['sources'],mapping['sourcesContent']) if name.endswith('/full-state-relay.ts')]==[candidate]
    helper=Path('scripts/engine/r16-cached-copy-plan.ts').read_text(encoding='utf8').replace('export function','function',1)
    safe=Path('scripts/engine/r16-safe-copy-transport.ts').read_text(encoding='utf8')
    sender,receiver=safe.split('export function createSafePayloadReceiver',1)
    sender=sender[sender.index('/** Experiment-only.'):].replace('export function','function',1)
    receiver='function createSafePayloadReceiver'+receiver
    assert helper in candidate and sender in candidate and receiver in candidate
    source_gate=read(spec['sourcePath']);assert source_gate['cases'][0]['status']=='PASS' and source_gate['status']=='FAIL'
    for p,h in (source_gate['hashes']|source_gate['artifactHashes']).items():assert sha(p)==h,p
    control=Path(source_gate['cases'][0]['details']['receipt']).parent
    for dpi in [1,1.5,2]:
        with Image.open(root/f'capture-pair-{dpi}-cdp.png') as a,Image.open(control/f'capture-pair-{dpi}-cdp.png') as b:
            assert a.size==b.size and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    return dict(exactProbeAndModuleTransforms=True,sourceMapMatchesCandidate=True,helperSourcesMatch=True,allThreeStaticPixelsMatchOriginal=True,productAdopted=False,gateBindings=len(gate['hashes'])+len(gate['artifactHashes']))
check('exact-isolated-candidate-and-original-static-pixels',substitutions)

def workload():
    assert len(cycles)==count;tokens=set()
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['token'] not in tokens;tokens.add(c['token'])
        assert c['completedFrames']==len(c['frames'])==120 and c['committedTicks']>=120
        assert c['lastTick']-c['firstTick']==c['committedTicks']
        assert len({f['captureSha256'] for f in c['frames']})==120
        for n,f in enumerate(c['frames']):
            dpi=[1,1.5,2][(i+(n>=60))%3]
            assert f['frame']==n and f['dpi']==dpi and f['physical']==[200*dpi,24*dpi]
            assert f['captures'][-1]['sha256']==f['captureSha256']
            assert 1<=len(f['captures'])<=20
        assert c['audioReady']['starts']==(i+1)*32 and c['audioReady']['decodes']==(i+1)*4 and c['audioReady']['liveCursors']==32
        assert c['audioClosed']['liveCursors']==0 and c['audioClosed']['contexts']==[]
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32
        assert c['retiredObserver']=={'width':0,'height':0}
        assert not [f for f in c['closedFonts'] if f['family'].startswith('NativeUiPinned')]
    return {'distinctCaptures':count*120,'committedTicks':sum(c['committedTicks'] for c in cycles),'pairedAudioSources':count*32,'distinctTokens':count}
check('declared-complete-original-per-cycle-workload-and-lifetimes',workload)
def observations():
    raw=read(root/'process-observations.json');assert len(raw)==count*2+1
    by_label={o['label']:json.loads(o['attempts'][-1]['stdout']) for o in raw}
    identity=None;attempts=0
    for o in raw:
        a=o['attempts'];assert 1<=len(a)<=3 and all(t['error'] for t in a[:-1]) and not a[-1]['error'];attempts+=len(a)
        t=json.loads(a[-1]['stdout']);assert t['status']=='MEASURED' and t['version']=='owned-process-tree/2'
        own=(t['rootPid'],t['rootBirth']);identity=identity or own;assert own==identity
        nodes={p['pid']:p for p in t['processes']}
        assert t['rssBytes']==sum(p['rssBytes'] for p in nodes.values())
        assert t['privateBytes']==sum(p['privateBytes'] for p in nodes.values())
        for p in nodes.values():
            assert p['snapshotBirth']==p['birthFileTime100ns']
            if p['pid']!=t['rootPid']:assert int(p['birthFileTime100ns'])>=int(nodes[p['parent']]['birthFileTime100ns'])
    for c in cycles:
        assert c['beforeCloseTree']==by_label['before-close-'+str(c['cycle'])]
        assert c['afterCloseTree']==by_label['after-close-'+str(c['cycle'])]
        assert len([p for p in c['beforeCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']])==2
        assert not [p for p in c['afterCloseTree']['processes'] if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']]
    return {'boundaries':count*2+1,'attempts':attempts,'parent':identity}
check('every-raw-process-observation-identity-accounting-and-native-retirement',observations)
def static_pairs():
    for i,dpi in enumerate([1.5,2,1]):
        p=root/f'capture-pair-{dpi}-geometry.json';inputs.append(p);g=read(p)
        assert g['cycle']==i and g['before']==g['after'] and g['zoom']==dpi and g['before']['dpi']==dpi
        assert g['pausedTick']==cycles[i]['lastTick']
        with Image.open(root/f'capture-pair-{dpi}-cdp.png') as a,Image.open(root/f'capture-pair-{dpi}-electron.png') as b:
            assert a.size==b.size==(200*dpi,24*dpi) and a.convert('RGBA').tobytes()==b.convert('RGBA').tobytes()
    return {'DPR':[1,1.5,2],'geometry':'Both PNGs and before/after geometry saved before exact assertion; geometry JSON additionally bound by this audit.'}
check('settled-static-capture-pairs-exact-for-all-three-DPR',static_pairs)
def budgets():
    warm=cycles[0]['afterCloseTree']['rssBytes']
    growth.extend((c['afterCloseTree']['rssBytes']-warm)/1048576 for c in cycles)
    memory_pass=all(g<=32 for g in growth);close_pass=all(c['closeMs']<=2000 for c in cycles)
    assert gate['cases'][1]['status']==('PASS' if memory_pass and close_pass else 'FAIL')
    assert gate['status']==('PASS' if memory_pass and close_pass else 'FAIL')
    return {'memoryBudget':'PASS' if memory_pass else 'FAIL','closeBudget':'PASS' if close_pass else 'FAIL',
            'maximumGrowthMiB':max(growth),'lastGrowthMiB':growth[-1],'over32MiBCycles':sum(g>32 for g in growth),'maximumCloseMs':max(c['closeMs'] for c in cycles)}
check('independent-original-first-warm-budget-verdict-preserved',budgets)
report={'identity':'r16-safe-copy-plan-workbench-evidence/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'qualification':'NOT_RUN','scope':'Evidence integrity and original budget verdict. Audit PASS is not memory or full R16 qualification.',
        'cases':cases,'growthMiB':growth,'hashes':{str(p):sha(p) for p in inputs}}
(out/'result.json').write_text(json.dumps(report,indent=2),encoding='utf8')
print(json.dumps({'path':str(out/'result.json'),'status':report['status'],'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
