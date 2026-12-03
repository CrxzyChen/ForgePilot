"""Independently count durable main allocations and preserve qualification limits."""
import copy, hashlib, json, statistics, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
BASE = Path(sys.argv[1]).resolve()
read = lambda p: json.loads(Path(p).read_text(encoding='utf-8-sig'))
hashes = {}
def sha(p):
    p = str(Path(p).resolve())
    if p not in hashes:
        with Path(p).open('rb') as f: hashes[p] = hashlib.file_digest(f, 'sha256').hexdigest()
    return hashes[p]
def bound(p):
    sha(p)
    return read(p)
def equal(a, b):
    assert abs(a-b) <= max(1, abs(b))*1e-12, (a, b)

spec = bound(BASE/'contract.json')
analysis = bound(BASE/'analysis.json')
gate = bound(analysis['gate'])
assert gate['status']=='PASS' and len(gate['cases'])==7 and all(c['status']=='PASS' for c in gate['cases'])
assert gate['changedInputs']==gate['skips']==gate['failures']==[]
for mapping in [gate['hashes'],gate['artifactHashes'],analysis['bindings']]:
    for p,h in mapping.items(): assert sha(p)==h,p
for p,h in spec['protectedHashes'].items(): assert sha(ROOT/p)==h,p
assert [r['arm'] for r in spec['runs']]==['B','C','C','B','B','C']
assert spec['decision']['minimumReductionPercent']==spec['decision']['rawMedianMaximumIncreasePercent']==5
assert spec['decision']['directionRequiredPairs']==2
expected=[]
for run in spec['runs']:
    out=Path(run['out']);cycles=bound(out/'cycles.json');profile=bound(out/'main-profile.json')['reply']['profile']
    assert len(cycles)==3
    for i,c in enumerate(cycles):
        assert c['cycle']==i and c['completedFrames']==len(c['frames'])==120
        assert len(set(f['captureSha256'] for f in c['frames']))==120
        assert c['committedTicks']==c['lastTick']-c['firstTick']>=120
        assert c['audioClosed']['starts']==c['audioClosed']['stops']==(i+1)*32
        assert c['audioClosed']['contexts']==[] and c['audioClosed']['liveCursors']==0
        assert c['audioReady']['decodes']==4 and c['audioReady']['resourceRequests']==(i+1)*4
        assert c['audioReady']['wavHashes']==(i+1)*8 and c['retiredObserver']==dict(width=0,height=0)
        assert not any(f['family'].startswith('NativeUiPinned') for f in c['closedFonts'])
        for p in c['beforeCloseTree']['processes']:
            if p['name'] in ['game-runtime.exe','ui-runtime-v2.exe']:
                assert not any(n['pid']==p['pid'] and n['birthFileTime100ns']==p['birthFileTime100ns'] for n in c['afterCloseTree']['processes'])
    samples=profile['samples'];assert len(set(s['ordinal'] for s in samples))==len(samples)
    nodes=bound(out/'classified-nodes.json');node_rows={n['id']:n for n in nodes['rows']}
    assert nodes['unknownSamples']==0 and len(node_rows)==len(nodes['rows'])
    total=sum(s['size'] for s in samples);assert all(s['size']>0 and s['nodeId'] in node_rows for s in samples)
    assert total==nodes['total']==sum(n['sampleBytes'] for n in nodes['rows'])
    ui=sum(s['size'] for s in samples if node_rows[s['nodeId']]['ui'])
    expected.append(dict(index=run['index'],arm=run['arm'],sampleBytes=total,sampledTicks=sum(c['committedTicks'] for c in cycles[1:]),ticks=sum(c['committedTicks'] for c in cycles),uiSampleBytes=ui,samples=len(samples),parent=bound(out/'parent-identity.json')))

def check(data):
    assert data['status']=='PASS' and not data.get('failure')
    assert len(data['cases'])==3 and all(c['status']=='PASS' for c in data['cases'])
    assert data['qualification']=='NOT_RUN' and data['memoryLeakRootCause']=='UNRESOLVED' and data['productChanged'] is False
    matrix=data['matrix'];assert matrix['parents']==6 and matrix['cycles']==18 and matrix['distinctFrames']==2160 and matrix['audioPairs']==576 and matrix['processBoundaries']==42
    assert len(matrix['rows'])==6
    assert matrix['totalTicks']==sum(r['ticks'] for r in expected) and matrix['sampledTicks']==sum(r['sampledTicks'] for r in expected)
    for row,want in zip(matrix['rows'],expected):
        for k,v in want.items(): assert row[k]==v,k
        equal(row['sampleBytesPerCommittedTick'],want['sampleBytes']/want['sampledTicks'])
        equal(row['uiSampleBytesPerCommittedTick'],want['uiSampleBytes']/want['sampledTicks'])
        assert row['unknownSamples']==0 and row['cycles']==3 and row['frames']==360
    assert len(set((r['parent']['pid'],r['parent']['creationTime']) for r in matrix['rows']))==6
    med=lambda key,arm:statistics.median(r[key] for r in matrix['rows'] if r['arm']==arm)
    b,c=med('sampleBytesPerCommittedTick','B'),med('sampleBytesPerCommittedTick','C')
    raw_b,raw_c=med('sampleBytes','B'),med('sampleBytes','C')
    ui_b,ui_c=med('uiSampleBytesPerCommittedTick','B'),med('uiSampleBytesPerCommittedTick','C')
    pairs=[dict(baselineIndex=bi,candidateIndex=ci,reductionPercent=100*(1-matrix['rows'][ci]['sampleBytesPerCommittedTick']/matrix['rows'][bi]['sampleBytesPerCommittedTick'])) for bi,ci in spec['decision']['pairs']]
    a=data['allocation'];direction=sum(p['reductionPercent']>0 for p in pairs)
    for k,v in dict(baselineMedianBytesPerTick=b,candidateMedianBytesPerTick=c,reductionPercent=100*(1-c/b),baselineMedianSampleBytes=raw_b,candidateMedianSampleBytes=raw_c,rawMedianIncreasePercent=100*(raw_c/raw_b-1),baselineUiMedianBytesPerTick=ui_b,candidateUiMedianBytesPerTick=ui_c,uiReductionPercent=100*(1-ui_c/ui_b)).items(): equal(a[k],v)
    assert a['pairs']==pairs and a['directionPairs']==direction
    material=100*(1-c/b)>=5 and 100*(raw_c/raw_b-1)<=5 and direction>=2
    assert data['decision']==('MATERIAL_MAIN_CUMULATIVE_ALLOCATION_REDUCTION_IN_THIS_DIAGNOSTIC' if material else 'NO_MATERIAL_MAIN_CUMULATIVE_ALLOCATION_REDUCTION_UNDER_FROZEN_RULE')

check(analysis)
controls=[]
def reject(name, mutate):
    clone=copy.deepcopy(analysis);mutate(clone)
    try:check(clone)
    except (AssertionError,KeyError,TypeError,ZeroDivisionError):controls.append(dict(id=name,status='PASS_REJECTED'))
    else:raise AssertionError('FALSE_EVIDENCE_ACCEPTED:'+name)
reject('missing-parent',lambda d:d['matrix']['rows'].pop())
reject('relabel-baseline-as-candidate',lambda d:d['matrix']['rows'][0].update(arm='C'))
reject('drop-frame-work',lambda d:d['matrix'].update(distinctFrames=2159))
reject('alter-main-sample-byte-total',lambda d:d['matrix']['rows'][0].update(sampleBytes=d['matrix']['rows'][0]['sampleBytes']+1))
reject('alter-tick-normalizer',lambda d:d['matrix']['rows'][0].update(sampledTicks=d['matrix']['rows'][0]['sampledTicks']+1))
reject('duplicate-parent-identity',lambda d:d['matrix']['rows'][1].update(parent=d['matrix']['rows'][0]['parent']))
reject('post-hoc-median-reduction',lambda d:d['allocation'].update(reductionPercent=d['allocation']['reductionPercent']+1))
reject('changed-pair-direction',lambda d:d['allocation'].update(directionPairs=0))
reject('hidden-unknown-sample',lambda d:d['matrix']['rows'][0].update(unknownSamples=1))
reject('claimed-RSS-qualification',lambda d:d.update(qualification='PASS'))
reject('claimed-leak-root-cause',lambda d:d.update(memoryLeakRootCause='RESOLVED'))
reject('unrecorded-product-change',lambda d:d.update(productChanged=True))
hardware=bound(BASE/'hardware-before.json');assert len(hardware['displayAdapters'])>=2
sha(Path(__file__))
result=dict(identity='r16-current-ui-main-allocation-pair-audit/1',status='PASS_PAIRED_MAIN_ALLOCATION_ONLY',cases=[dict(id=n,status='PASS') for n in ['all-source-artifact-bindings-current','all-original-per-cycle-work-and-resource-retirements','independent-main-sample-and-tick-recomputation','frozen-median-and-paired-decision','twelve-false-evidence-controls']],controls=controls,allocation=analysis['allocation'],decision=analysis['decision'],matrix={k:v for k,v in analysis['matrix'].items() if k!='rows'},hashes=hashes,qualification='NOT_RUN',formalAdmission=False,memoryLeakRootCause='UNRESOLVED',wholeStudioAllocation='NOT_MEASURED',longRssQualification='NOT_RUN',productChanged=False)
(BASE/'audit-result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({**result,'hashes':len(hashes)},ensure_ascii=True))
