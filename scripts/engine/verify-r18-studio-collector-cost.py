"""Independent per-arm statistics and actual work/owner validation. No admission threshold."""
import copy
import hashlib
import json
import math
import pathlib
import re
import sys
import tempfile
from r18_studio_draw_ledger import counter, duration, assemble

def read(p):
    return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()
def stats(values):
    assert values and all(duration(v) for v in values)
    s=sorted(values)
    return {'samples':len(s), **{k:s[math.ceil(len(s)*q)-1] for k,q in [('p50',.5),('p95',.95),('p99',.99),('max',1)]}}

def validate(d):
    n,w=(4200,600) if d['phase']=='matrix' else (120,20)
    assert d['status']=='PASS' and d['targetDraws']==n and d['warmupDraws']==w
    assert d['exit']=={'code':0,'signal':None} and not d['retirement']['alive'] and d['sourcePreserved'] is True
    assert d['geometry']['scaleFactor']==1 and d['geometry']['content']['width']==1280 and d['geometry']['content']['height']==720
    assert d['initial']['tick']==1 and d['initialRead']['tick']==1
    assert d['gpu']['status']=='MEASURED' and d['canvas']['width']>0 and d['canvas']['height']>0 and d['canvas']['dpr']==1
    c=d['common'];rows=c['rows']
    assert c['version']=='studio-common-draw-cost/1' and c['status']=='CAPTURED' and c.get('failure') is None and c['target']==n and len(rows)==n
    assert counter(c['pending']) and counter(c['attempts']) and c['attempts']==n+c['pending']<=43200
    assert duration(c['timeOrigin'])
    owner=(rows[0]['session'],rows[0]['generation'])
    assert isinstance(owner[0],str) and owner[0].startswith('session:') and counter(owner[1]) and owner[1]>0
    prior_end=0;prior_tick=0;prior_candidate=0
    for i,r in enumerate(rows,1):
        assert counter(r['ordinal']) and r['ordinal']==i and (r['session'],r['generation'])==owner
        assert counter(r['tick']) and counter(r['candidateTick']) and prior_tick<=r['tick']<=r['candidateTick'] and prior_candidate<=r['candidateTick']
        assert duration(r['startMs']) and duration(r['endMs']) and prior_end<=r['startMs']<=r['endMs']
        assert type(r['reused']) is bool and 'presentId' not in r
        prior_end,prior_tick,prior_candidate=r['endMs'],r['tick'],r['candidateTick']
    advances=d['advances'];assert advances['status']=='COMPLETE' and 0<len(advances['rows'])<=43200
    frontier=0;ends=set()
    for a in advances['rows']:
        assert all(counter(a[k]) for k in ('first','count','tick','generation')) and a['count']>0
        assert a['first']==frontier and a['tick']==a['first']+a['count'] and duration(a['durationMs'])
        assert (a['session'],a['generation'])==owner
        frontier=a['tick'];ends.add(frontier)
    assert frontier==d['finalPaused']['tick']
    assert all(r['candidateTick'] in ends for r in rows)
    begin,end=rows[w-1]['candidateTick'],rows[-1]['candidateTick'];assert begin<end<=frontier
    measured=[a for a in advances['rows'] if a['first']>=begin and a['tick']<=end]
    assert measured and measured[0]['first']==begin and measured[-1]['tick']==end and sum(a['count'] for a in measured)==end-begin
    selected=d['mode']=='on';assert d['ledger']['finalCount']==int(selected)
    cut=d['initialRead']['renderSnapshot'].get('commitObservation')
    if not selected:
        assert cut is None and 'draws' not in d and d['ledger']['report'] is None
    else:
        assert cut and cut['session']==owner[0]
        l=d['ledger']['report'];o=d['draws']
        assert l['version']=='studio-native-commit-ledger/1' and l['status']=='COMPLETE' and l['closed'] is True and l['failure'] is None and l['omitted']==0 and l['capacity']==43200
        assert l['session']==owner[0] and l['beforeTick']==0 and l['afterTick']==frontier and len(l['commits'])==frontier
        assert all(counter(a['tick']) and a['tick']==i and duration(a['simulationMs']) for i,a in enumerate(l['commits'],1))
        assert o['status']=='CAPTURED' and o['targetFrames']==n and o['failedDraws']==0 and o.get('failure') is None and o['attempts']==c['attempts'] and o['pending']==c['pending']
        assert o['owner']=={'session':owner[0],'generation':owner[1],'revision':l['revision']} and len(o['frames'])==n
        assert len({r['drawId'] for r in o['frames']})==n
        previous_cut=0
        for r,f in zip(rows,o['frames']):
            assert f['ordinal']==r['ordinal'] and f['tick']==r['tick'] and f['committedThrough']==r['candidateTick'] and f['reusedPixels']==r['reused']
            assert counter(f['cutId']) and f['cutId']>=previous_cut;previous_cut=f['cutId']
            assert r['startMs']<=f['drawStartMs']<=f['drawEndMs']<=r['endMs'] and 'presentId' not in f
        if n==4200:
            assembled=assemble(o,l);assert len(assembled['measuredSimulation'])==end-begin
    span=rows[-1]['startMs']-rows[w-1]['startMs'];assert span>0
    return {'preset':d['preset'],'repetition':d['repetition'],'mode':d['mode'],
            'drawCpuMs':stats([r['endMs']-r['startMs'] for r in rows[w:]]),
            'drawIntervalMs':stats([rows[i]['startMs']-rows[i-1]['startMs'] for i in range(w,n)]),
            'advanceBatchMs':{str(count):stats([a['durationMs'] for a in measured if a['count']==count]) for count in sorted({a['count'] for a in measured})},
            'work':{'measurementStartTick':begin,'measurementEndTick':end,'committedTicks':end-begin,'totalCommittedTicks':frontier,'measuredBatches':len(measured),'measuredDraws':n-w,'drawStartSpanMs':span,'drawsPerSecond':(n-w)*1000/span,'ticksPerSecond':(end-begin)*1000/span,'reusedMeasuredDraws':sum(r['reused'] for r in rows[w:]),'pendingAttempts':c['pending']},
            'canvas':d['canvas'],'qualification':'NOT_RUN'}

if __name__=='__main__':
    matrix_path=pathlib.Path(sys.argv[1]).resolve();matrix=read(matrix_path);phase=matrix['phase']
    expected=[('mixed',0,m) for m in ('off','on')] if phase=='preflight' else [(p,r,m) for p in ('2d','3d','mixed') for r,order in enumerate((('off','on'),('on','off'),('off','on')),1) for m in order]
    assert [(r['preset'],r['repetition'],r['mode']) for r in matrix['rows']]==expected
    assert matrix['referenceBefore']['id']==matrix['referenceAfter']['id'],'REFERENCE_DRIFT'
    bindings={};parents=set();results=[];raws=[]
    def bind(p,h=None):
        p=str(pathlib.Path(p).resolve());actual=sha(p);assert h is None or actual==h,p
        assert p not in bindings or bindings[p]==actual;bindings[p]=actual
    bind(matrix_path);bind(__file__);bind(pathlib.Path(__file__).with_name('r18_studio_draw_ledger.py'))
    gp=matrix_path.parent/'generation.json';g=read(gp);bind(gp)
    for key in ('source','actor','generator'):bind(g[key],g[key+'Sha256'])
    for scheduled in matrix['rows']:
        assert scheduled['exitCode']==0;log=pathlib.Path(scheduled['log']);bind(log);lines=log.read_text(encoding='utf-8').splitlines()
        markers=[json.loads(line) for line in lines if line.startswith('{"raw":')];assert len(markers)==1
        raw_path=pathlib.Path(markers[0]['raw']);bind(raw_path);d=read(raw_path)
        assert (d['preset'],d['repetition'],d['mode'])==(scheduled['preset'],scheduled['repetition'],scheduled['mode']) and d['phase']==phase
        gate=[line.split('; ',1)[1] for line in lines if line.startswith('PASS studio-collector-cost:')];assert len(gate)==1
        gate_path=pathlib.Path(gate[0])/'result.json';bind(gate_path);receipt=read(gate_path)
        assert receipt['status']=='PASS' and len(receipt['cases'])==1 and receipt['cases'][0]['status']=='PASS' and not receipt['failures'] and not receipt['skips'] and not receipt['changedInputs']
        for p,h in {**receipt['hashes'],**receipt['artifactHashes']}.items():bind(p,h)
        owners=read(raw_path.parent/'owned.json');main=[r for r in owners if r['pid']==d['pid']];assert len(main)==1
        parent=(main[0]['pid'],main[0]['birth']);assert parent not in parents;parents.add(parent)
        result=validate(d);result['raw']=str(raw_path);result['gate']=str(gate_path);result['retiredObservedOwners']=len(owners);results.append(result);raws.append(d)
    # Corruption controls exercise semantic checks, not only gate status labels.
    control_source=next(d for d in raws if d['mode']=='on')
    controls=[]
    mutations={
        'missing-draw':lambda d:d['common']['rows'].pop(),
        'foreign-draw':lambda d:d['common']['rows'][4].update(session='session:foreign'),
        'retrograde-clock':lambda d:d['common']['rows'][4].update(startMs=-1),
        'future-draw':lambda d:d['common']['rows'][4].update(tick=2**40),
        'boolean-advance-duration':lambda d:d['advances']['rows'][1].update(durationMs=True),
        'missing-batch':lambda d:d['advances']['rows'].pop(2),
        'foreign-advance':lambda d:d['advances']['rows'][2].update(session='session:foreign'),
        'truncated-advances':lambda d:d['advances'].update(status='TRUNCATED'),
        'collector-clock-outside-common':lambda d:d['draws']['frames'][2].update(drawEndMs=2**40),
        'missing-native-commit':lambda d:d['ledger']['report']['commits'].pop(),
        'false-present-alias':lambda d:d['common']['rows'][1].update(presentId='fake'),
        'live-owner':lambda d:d['retirement'].update(alive=[{'pid':d['pid']}]),
    }
    for name,mutate in mutations.items():
        d=copy.deepcopy(control_source);mutate(d)
        try:validate(d)
        except (AssertionError,ValueError,KeyError):controls.append({'id':name,'status':'REJECTED'})
        else:raise AssertionError('ACCEPTED_CORRUPTION:'+name)
    pairs=[]
    for preset,rep in dict.fromkeys((r['preset'],r['repetition']) for r in results):
        arms={r['mode']:r for r in results if r['preset']==preset and r['repetition']==rep};off,on=arms['off'],arms['on']
        for key in ('width','height','dpr','unmaskedRenderer','unmaskedVendor'):assert off['canvas'][key]==on['canvas'][key],key
        deltas={}
        for metric in ('drawCpuMs','drawIntervalMs'):
            deltas[metric]={k:{'onMinusOff':on[metric][k]-off[metric][k],'onDividedByOff':on[metric][k]/off[metric][k] if off[metric][k] else None} for k in ('p50','p95','p99','max')}
        deltas['advanceBatchMs']={count:{k:{'onMinusOff':on['advanceBatchMs'][count][k]-off['advanceBatchMs'][count][k],'onDividedByOff':on['advanceBatchMs'][count][k]/off['advanceBatchMs'][count][k] if off['advanceBatchMs'][count][k] else None} for k in ('p50','p95','p99','max')} for count in sorted(set(off['advanceBatchMs'])&set(on['advanceBatchMs']))}
        pairs.append({'preset':preset,'repetition':rep,'deltas':deltas,'offWork':off['work'],'onWork':on['work'],'batchClassesOff':list(off['advanceBatchMs']),'batchClassesOn':list(on['advanceBatchMs'])})
    out=pathlib.Path(tempfile.mkdtemp(prefix='verified-',dir=matrix_path.parent.parent))
    record={'identity':'r18-studio-collector-cost-verification/1','phase':phase,'status':'PASS_WIRING_ONLY' if phase=='preflight' else 'MEASURED_CONDITIONAL_COLLECTOR_COST','reference':matrix['referenceBefore'],'independentParents':len(parents),'arms':results,'pairs':pairs,'corruptionControls':controls,'sourceHashes':bindings,'qualification':'NOT_RUN','formalAdmission':False,'limitations':['Identical common measurement probes perturb both arms.','Sequential declared order, no significance or individual-layer causal attribution.','Draw CPU section and intervals are not fullframe, GPU time or OS presents.','No physical input, bounded-memory qualification or permitted-overhead threshold is established.']}
    (out/'record.json').write_text(json.dumps(record,indent=2),encoding='utf-8')
    print(json.dumps({'record':str(out/'record.json'),'status':record['status'],'arms':len(results),'controls':len(controls)}))
