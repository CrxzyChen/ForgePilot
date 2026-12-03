"""Receiver wall scopes are disjoint; nested inclusive timings are not additive."""
import copy,hashlib,json,math,pathlib,statistics,sys
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def stats(xs):
    xs=sorted(xs);return dict(samples=len(xs),mean=statistics.mean(xs),p95=xs[math.ceil(.95*len(xs))-1],maximum=xs[-1],total=sum(xs)) if xs else dict(samples=0)
def finite(x):return isinstance(x,(float,int)) and not isinstance(x,bool) and math.isfinite(x) and x>=0
phases={'layout_expand','subscription_total','order_check','apply_publication','unpack_controller','audio_apply','delta_validate','patch_apply','number_admission','own_final_payload','layout_commit','store_publish','receive_remainder'}
def validate(raw):
    assert raw['status']=='PASS' and len(raw['inputs'])==120 and raw['retirement']==dict(checked=13,alive=[])
    assert raw['warmup']['tick']>=600 and raw['warmup']['drained'] and raw['optionalStageReports']=='RECEIVER_PHASES_ONLY'
    assert raw['optionalDiagnostics']==dict(fence='undefined',gpu='undefined',schedule='undefined',drawControl='undefined')
    assert raw['webglContext']['preserveDrawingBuffer'] and not raw['webglContext']['desynchronized']
    r=raw['receiverPhases'];assert r['capacity']==8192 and not r['active'] and 0<len(r['rows'])<=8192
    assert r['scope']=='SYNCHRONOUS_PRIVATE_PORT_AFTER_ENVELOPE_THROUGH_ACK_EXCLUSIVE_AND_INCLUSIVE_NOT_NATIVE_SELF'
    assert {k for row in r['rows'] for k in row['exclusive']}==phases
    previous_serial=previous_tick=-1
    for row in r['rows']:
        assert isinstance(row['serial'],int) and row['serial']>previous_serial and isinstance(row['tick'],int) and row['tick']>=previous_tick
        previous_serial,previous_tick=row['serial'],row['tick'];assert not row['failed'] and finite(row['elapsedMs'])
        assert set(row['exclusive'])==set(row['inclusive'])==set(row['calls']) and set(row['calls'])<=phases
        assert all(isinstance(v,int) and v>0 for v in row['calls'].values())
        for k in row['exclusive']:assert finite(row['exclusive'][k]) and finite(row['inclusive'][k]) and row['exclusive'][k]<=row['inclusive'][k]+.001
        assert abs(sum(row['exclusive'].values())-row['elapsedMs'])<.001
        assert abs(row['inclusive']['receive_remainder']-row['elapsedMs'])<.001 and row['calls']['receive_remainder']==1
        for k in ('layout_expand','subscription_total','own_final_payload','layout_commit','store_publish'):assert row['calls'][k]==1
    return r['rows']
path=pathlib.Path(sys.argv[1]).resolve();gp=pathlib.Path(sys.argv[2]).resolve();raw=read(path);gate=read(gp)
assert gate['status']=='PASS' and not gate['failures'] and not gate['skips'] and not gate['changedInputs'] and len(gate['cases'])==1
assert gate['artifactHashes'][str(path)]==sha(path)
rows=validate(raw);assert raw['receiverPhases']==read(path.parent/'receiver-phases.json')
negative=[]
for name,edit in [
 ('negative-phase',lambda r:r['receiverPhases']['rows'][0]['exclusive'].__setitem__('layout_expand',-1)),
 ('double-count-inclusive',lambda r:r['receiverPhases']['rows'][0].__setitem__('exclusive',dict(r['receiverPhases']['rows'][0]['inclusive']))),
 ('duplicate-serial',lambda r:r['receiverPhases']['rows'][1].__setitem__('serial',r['receiverPhases']['rows'][0]['serial'])),
 ('incomplete-scope',lambda r:r['receiverPhases'].__setitem__('active',True)),
 ('hidden-failure',lambda r:r['receiverPhases']['rows'][0].__setitem__('failed',True)),
 ('wrong-phase',lambda r:r['receiverPhases']['rows'][0]['exclusive'].__setitem__('invented',0)),
 ('short-input-cohort',lambda r:r['inputs'].pop()),
 ('unsafe-presentation',lambda r:r['webglContext'].__setitem__('desynchronized',True)),
]:
    r=copy.deepcopy(raw);edit(r)
    try:validate(r)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)
groups={}
for name,cohort in [('all',rows),('delta',[r for r in rows if 'patch_apply' in r['calls']]),('other',[r for r in rows if 'patch_apply' not in r['calls']])]:
    groups[name]=dict(elapsed=stats([r['elapsedMs'] for r in cohort]),exclusive={p:stats([r['exclusive'].get(p,0) for r in cohort]) for p in sorted(phases)},inclusive={p:stats([r['inclusive'].get(p,0) for r in cohort]) for p in sorted(phases)},calls={p:sum(r['calls'].get(p,0) for r in cohort) for p in sorted(phases)})
contract=pathlib.Path('docs/development/contracts/N08-RECEIVER-OPERATION-PHASES.json').resolve()
record=dict(identity='n08-receiver-operation-phases-analysis/1',status='COMPLETE_SYNCHRONOUS_RECEIVER_SCOPES_VALIDATED',qualification='NOT_RUN',rows=len(rows),serials=[rows[0]['serial'],rows[-1]['serial']],ticks=[rows[0]['tick'],rows[-1]['tick']],groups=groups,negativeControls=negative,input=raw['measurement']['input'],retirement=raw['retirement'],limitations=['Scope begins after envelope checks and MessageEvent data decoding, ends after transportACK. Deserialize is not included; earlier traces measured it separately.','Wall scope includes preemption/GC/diagnostic overhead; no builtin selfCPU or GPU time is inferred. Only exclusive costs may be added.','All measured1036oractualrows retained within8192bound; delta andotherpublication cohorts remain separate. Scalar-only messages cannot dilute the reported delta cohort.','Global observer is enabled only in renderer. Shared transformed modules also contain disabled helper calls in other bundles, so even this bounded diagnostic is not an uninstrumented candidate/control.','InputP95 remains diagnostic, not physical output or completeN08qualification. Preserved presenter flags alone do not constitute new temporal flicker acceptance.'],hashes={str(p):sha(p) for p in [path,gp,path.parent/'receiver-phases.json',contract,pathlib.Path(__file__).resolve()]})
out=path.parent/'receiver-operation-analysis.json'
with out.open('x',encoding='utf8') as f:json.dump(record,f,indent=2);f.write('\n')
print(json.dumps(dict(path=str(out),rows=len(rows),all=groups['all']['elapsed'],delta=groups['delta']['elapsed'],deltaExclusive={k:v['mean'] for k,v in groups['delta']['exclusive'].items()},negativeControls=len(negative))))
