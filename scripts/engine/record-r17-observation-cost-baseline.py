import copy
import hashlib
import json
import math
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
read=lambda p:json.loads(Path(p).read_text(encoding='utf-8'))
sha=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
gate_path=ROOT/'artifacts/engine-functional/R17/observation-cost-baseline/run-7FwF5i/result.json'
gate=read(gate_path);assert gate['status']=='FAIL' and len(gate['failures'])==27 and gate['skips']==[] and gate['changedInputs']==[]
bindings={str(gate_path):sha(gate_path)}
for p,h in {**gate['hashes'],**gate['artifactHashes']}.items():
    path=(ROOT/p).resolve();assert sha(path)==h,str(path);bindings[str(path)]=h
raw=read(next(p for p in gate['artifactHashes'] if p.endswith('observations.json')))
profile=read(ROOT/'docs/testing/R17-OBSERVATION-COST-BASELINE-v1.json')
expected=[(rep+1,preset,mode) for rep,order in enumerate(profile['orders']) for preset in profile['presets'] for mode in order]
assert [(r['repetition'],r['preset'],r['mode']) for r in raw]==expected
assert len({r['nativePid'] for r in raw})==27
refs={}
for row in raw:
    refs.setdefault(row['preset'],[s['receipt']['ticks'] for s in row['samples']])

def validate(row):
    assert row['status']=='FAIL' and 'Complete solver persistence is not installed' in row['error']
    assert row['afterCloseObservation'] is None and len(row['samples'])==32
    for i,s in enumerate(row['samples']):
        receipt=s['receipt']
        assert s['tick']==i and s['phase']==('warm' if i<8 else 'measured')
        assert math.isfinite(s['ms']) and s['ms']>=0
        assert receipt['failure'] is None and receipt['start_tick']==i and receipt['next_tick']==i+1 and receipt['sequence']==i
        assert receipt['work']['module_compilations']==1
        assert receipt['ticks']==refs[row['preset']][i]
        assert ('timing' in receipt)==(row['mode']=='counters')
        assert ('sdk_access_work' in receipt)==(row['mode']=='counters')
        if row['mode']=='counters':assert len(receipt['timing']['records'])==1
for row in raw:validate(row)
def stats(values):
    values=sorted(values);return dict(n=len(values),p50=values[math.ceil(len(values)*.5)-1],p95=values[math.ceil(len(values)*.95)-1],max=max(values))
groups=[dict(preset=r['preset'],mode=r['mode'],repetition=r['repetition'],openMs=r['openMs'],closeMs=r['closeMs'],**stats([s['ms'] for s in r['samples'] if s['phase']=='measured'])) for r in raw]
contrasts=[]
for rep in [1,2,3]:
    for preset in profile['presets']:
        chosen={g['mode']:g for g in groups if g['repetition']==rep and g['preset']==preset}
        for mode in ['counters','projection']:
            contrasts.append(dict(repetition=rep,preset=preset,mode=mode,p95DeltaMs=chosen[mode]['p95']-chosen['default']['p95'],p95Ratio=chosen[mode]['p95']/chosen['default']['p95']))
controls=[]
for name,mutate in [
    ('changed-committed-state',lambda r:r['samples'][0]['receipt']['ticks'][0]['state'].update(random=0)),
    ('fabricated-checkpoint-pass',lambda r:r.update(status='PASS')),
    ('missing-sample',lambda r:r['samples'].pop()),
    ('nonfinite-timing',lambda r:r['samples'][0].update(ms=float('nan'))),
]:
    row=copy.deepcopy(raw[0]);mutate(row)
    try:validate(row)
    except AssertionError:controls.append(name)
    else:raise AssertionError('Accepted invalid baseline '+name)
bindings[str(Path(__file__).resolve())]=sha(__file__)
out=Path(tempfile.mkdtemp(prefix='record-',dir=ROOT/'artifacts/engine-functional/r17-observation-cost-baseline'))
record=dict(identity='r17-observation-cost-baseline-record/1',status='RAW_COST_RECORDED_CHECKPOINT_REQUIREMENT_UNAVAILABLE',
    gate=str(gate_path),originalGateStatus='FAIL',originalFailedCases=27,completeCells=27,rawTicks=864,measuredTicks=648,warmTicks=216,
    selectedCommittedRecordEquality=True,completeSolverStateEquality='NOT_RUN_UNAVAILABLE',retiredProjectionOwners=27,
    groups=groups,withinRepetitionContrasts=contrasts,corruptionControls=controls,bindings=bindings,
    scope='Actual headless native host default/counter/projection flag paths, three presets and rotated three repetitions. All 32 committed Tick records per cell are exactly equal within each preset, including returned script state/random and component updates. Complete solver checkpoint was explicitly refused after every cell. Original gate remains FAIL; data is diagnostic only.',
    limitations=['The initial actor selected an unavailable complete solver persistence endpoint for final equality; it is an invalid prerequisite for qualifying the selected existing observer paths, not evidence of a new runtime regression.',
                'Committed records and component updates do not expose the full solver state. No full-authority equivalence or solver rollback claim.',
                'Only 8 warm plus 24 measured Tick calls per cell. Shared parent/compiler cache and session-order effects remain; no overhead tolerance, 3x100 qualification, MCP or GUI observation-cost qualification.',
                'Parent CPU includes wrapper cost and excludes native CPU; no complete process-tree memory or negligible-instrumentation-overhead claim.'],
    staticVerification=dict(lintExitCode=0,toolChunk='31319f'),qualification='NOT_RUN',formalAdmission=False,formalProgress='33/48')
path=out/'record.json';path.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(path),sha256=sha(path),bindings=len(bindings),originalFailures=27,matchedTicks=864,groups=groups,controls=len(controls))),flush=True)
