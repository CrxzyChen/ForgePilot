import copy
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path=ROOT/'artifacts/engine-functional/R17/observation-cost-v2/run-5GAgqj/result.json'
gate=read(gate_path)
assert gate['status']=='PASS' and len(gate['cases'])==27 and gate['failures']==[] and gate['skips']==[] and gate['changedInputs']==[]
bindings={str(gate_path):sha(gate_path)}
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():
    path=(ROOT/p).resolve();assert sha(path)==h,str(path);bindings[str(path)]=h
profile_path=ROOT/'docs/testing/R17-OBSERVATION-COST-v2.json';profile=read(profile_path)
prior=read(ROOT/profile['priorFailure']);assert prior['status']=='FAIL' and len(prior['failures'])==27
prior_raw_path=next(p for p in prior['artifactHashes'] if p.endswith('observations.json'))
assert sha(prior_raw_path)==prior['artifactHashes'][prior_raw_path]
bindings[str(Path(prior_raw_path).resolve())]=sha(prior_raw_path)
prior_rows=read(prior_raw_path)
raw_root=ROOT/'artifacts/engine-functional/r17-observation-cost-v2/run-7P1MSM'
expected=[(rep+1,preset,mode) for rep,order in enumerate(profile['orders']) for preset in profile['presets'] for mode in order]
fixture=read(ROOT/profile['fixture'])
rows=[read(raw_root/f'{rep}-{preset}-{mode}.json') for rep,preset,mode in expected]
assert [c['id'] for c in gate['cases']]==[r['label'] for r in rows]
assert all(c['status']=='PASS' for c in gate['cases'])
assert len({r['observerPid'] for r in rows})==len({r['nativePid'] for r in rows})==27
def statistics(values):
    v=sorted(values)
    return dict(n=len(v),p50=v[math.ceil(len(v)*.5)-1],p95=v[math.ceil(len(v)*.95)-1],max=v[-1])
references={}
for row in rows:
    references.setdefault(row['preset'],dict(ticks=[s['receipt']['ticks'] for s in row['samples']],components=row['finalObservation']['components']))

def validate(row):
    assert row['status']=='PASS' and len(row['samples'])==108
    assert row['options']==profile['modes'][row['mode']]
    assert row['checkpointRefusal']['code']=='SDK_PHYSICS_SAVE_UNAVAILABLE'
    assert row['afterCloseObservation'] is None
    if row['mode']=='projection':assert row['observationWork']['components']>0
    else:assert row['observationWork'] is None
    assert row['finalObservation']['tick']==108
    assert row['finalObservation']['components']==references[row['preset']]['components']
    assert len(row['finalObservation']['components'])=={'2d':13,'3d':17,'mixed':19}[row['preset']]
    for i,s in enumerate(row['samples']):
        receipt=s['receipt']
        assert s['tick']==i and s['phase']==('warm' if i<8 else 'measured')
        assert math.isfinite(s['ms']) and s['ms']>=0
        assert all(isinstance(s['parentCpu'][k],(int,float)) and s['parentCpu'][k]>=0 for k in ['user','system'])
        assert receipt['failure'] is None and receipt['sequence']==i and receipt['start_tick']==i and receipt['next_tick']==i+1
        assert receipt['ticks']==references[row['preset']]['ticks'][i]
        assert receipt['work']['module_compilations']==1
        assert ('timing' in receipt)==(row['mode']=='counters') and ('sdk_access_work' in receipt)==(row['mode']=='counters')
        if row['mode']=='counters':
            records=receipt['timing']['records'];assert len(records)==1
            assert records[0]['tick']==i and records[0]['committed'] is True and records[0]['elapsed_ms']>=0
    for group in row['groups']:
        assert {k:v for k,v in group.items() if k!='phase'}==statistics([s['ms'] for s in row['samples'] if s['phase']==group['phase']])
    assert [g['n'] for g in row['groups']]==[8,100]

groups=[]
for row in rows:
    validate(row)
    previous=next(r for r in prior_rows if (r['preset'],r['mode'],r['repetition'])==(row['preset'],row['mode'],row['repetition']))
    assert [s['receipt']['ticks'] for s in previous['samples']]==[s['receipt']['ticks'] for s in row['samples'][:32]]
    process_path=raw_root/(row['label']+'-process.json');process=read(process_path)
    assert process['pid']==row['observerPid'] and process['exitCode']==0
    assert process['args'][1]=='--child' and process['args'][2].endswith(row['label']+'-job.json')
    assert str(process_path) in bindings
    seed=next(s for s in fixture['presets'] if s['preset']==row['preset'])
    for p,h in seed['sourceHashes'].items():assert sha(Path(row['root'])/p)==h
    measured=next(g for g in row['groups'] if g['phase']=='measured')
    groups.append(dict(preset=row['preset'],mode=row['mode'],repetition=row['repetition'],openMs=row['openMs'],closeMs=row['closeMs'],**measured))
contrasts=[]
for rep in [1,2,3]:
    for preset in profile['presets']:
        selected={g['mode']:g for g in groups if g['repetition']==rep and g['preset']==preset}
        for mode in ['counters','projection']:
            contrasts.append(dict(repetition=rep,preset=preset,mode=mode,p95DeltaMs=selected[mode]['p95']-selected['default']['p95'],p95Ratio=selected[mode]['p95']/selected['default']['p95']))
controls=[]
for name,mutate in [
    ('changed-state',lambda r:r['samples'][0]['receipt']['ticks'][0]['state'].update(random=0)),
    ('invented-solver-support',lambda r:r['checkpointRefusal'].update(code='PASS')),
    ('hidden-timing-on-default',lambda r:r['samples'][0]['receipt'].update(timing={})),
    ('dropped-tail-sample',lambda r:r['samples'].pop()),
    ('removed-final-component',lambda r:r['finalObservation']['components'].pop()),
    ('unretired-owner',lambda r:r.update(afterCloseObservation={'components':1})),
    ('wrong-p95',lambda r:r['groups'][1].update(p95=0)),
]:
    row=copy.deepcopy(rows[0]);mutate(row)
    try:validate(row)
    except (AssertionError,KeyError):controls.append(name)
    else:raise AssertionError('Accepted corrupt evidence '+name)
bindings[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=raw_root.parent))
record=dict(identity='r17-observation-cost-record/2',status='SCOPED_OBSERVABLE_PARITY_AND_FIXED_COST_SAMPLING_VERIFIED',gate=str(gate_path),priorFailure=profile['priorFailure'],priorFailureStatus='FAIL_PRESERVED',unchangedOriginalCommittedPrefixTicks=864,cells=27,rawTicks=2916,measuredTicks=2700,warmTicks=216,observerProcesses=27,nativeProcesses=27,selectedComponentsByPreset={'2d':13,'3d':17,'mixed':19},checkpointUnavailableChecks=27,groups=groups,withinRepetitionContrasts=contrasts,corruptionControls=controls,bindings=bindings,
    scope='Current headless native host default/counter/projection paths; three independent fresh-Node/native-process repetitions per preset/mode, 8 warm and 100 measured Tick calls. Complete committed records and final selected observable components match. Positive projection ownership and retirement checked, actual SDK/timing selection verified. All complete solver checkpoints explicitly refuse; no whole solver state/rollback claim.',
    limitations=['Selected headless native observation cost only; not GUI/MCP transcript or RSS sampler overhead, whole R17 latency qualification or full solver-state equivalence.',
                'Sequential rotated groups control declared order but do not eliminate OS/load noise; P95 differences and ratios are descriptive, not confidence intervals or causal per-call overhead.',
                'No numeric equivalence tolerance is invented. Parent CPU excludes native CPU. Memory and other entry/category qualification remain NOT_RUN.',
                'Original 27 checkpoint-assumption failures are preserved; the versioned method checks existing observable semantics without adding solver persistence.'],
    staticVerification=dict(lintExitCode=0,toolChunk='bb8b9a'),qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=sha(path),bindings=len(bindings),controls=len(controls),maxP95=max(g['p95'] for g in groups),maxSample=max(g['max'] for g in groups),contrastRanges={mode:dict(minDelta=min(c['p95DeltaMs'] for c in contrasts if c['mode']==mode),maxDelta=max(c['p95DeltaMs'] for c in contrasts if c['mode']==mode)) for mode in ['counters','projection']})),flush=True)
