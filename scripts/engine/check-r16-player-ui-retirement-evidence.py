"""Failure baseline, original Rust ledger, and ordinary window retirement receipts."""
import hashlib
import json
from pathlib import Path
import sys
import tempfile
import traceback

read=lambda p:json.loads(Path(p).read_text(encoding='utf8'))
digest=lambda p:hashlib.sha256(Path(p).read_bytes()).hexdigest()
assert len(sys.argv)==8, 'focused receipt, Rust receipt, build receipt, normal100, normal150, failure100, failure150'
focused_path,rust_path,build_path,*window_paths=map(Path,sys.argv[1:])
cases=[];hashes={str(Path(__file__)):digest(__file__)}

def case(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})

def bind(path):
    r=read(path);hashes[str(path)]=digest(path)
    assert r['status']=='PASS' and not r.get('changedInputs',[])
    for p,h in (r.get('hashes',{})|r.get('artifactHashes',{})|r.get('binaries',{})).items():
        assert digest(p)==h,p;hashes[p]=h
    return r

def baseline():
    path=Path('artifacts/engine-functional/R16/player-ui-replacement-retirement-baseline/run-v7Jjd3/result.json')
    r=read(path);assert r['status']=='FAIL' and not r['changedInputs']
    hashes[str(path)]=digest(path)
    for p,h in r['hashes'].items():
        snapshot=path.parent/r['sourceSnapshots'][p]
        assert digest(snapshot)==h,p;hashes[str(snapshot)]=h
    for p,h in r['artifactHashes'].items():assert digest(p)==h;hashes[p]=h
    cargo=read(next(iter(r['artifactHashes'])))
    names={c['name'].split('::')[-1]:c['status'] for c in cargo['cases']}
    assert cargo['exit']==101 and names=={
        'r16_ui_replacement_external_lease_failure_is_terminal':'FAILED',
        'r16_ui_replacement_records_old_owner_retirement_before_new_view':'FAILED',
        'r16_ui_replacement_rejected_next_view_preserves_old_for_cleanup':'ok'}
    current=bind(focused_path)
    now=read(current['cases'][0]['details']['receipt'])
    assert now['exit']==0 and len(now['cases'])==3 and all(c['status']=='ok' for c in now['cases'])
    assert {c['name'].split('::')[-1] for c in now['cases']}==set(names)
    test='crates/player/src/native_ui_delivery_v2_tests.rs'
    assert digest(test)==r['hashes'][test], 'BASELINE_ASSERTIONS_CHANGED'
    return {'baselinePassed':1,'baselineFailed':2,'currentPassed':3,'sameTestSource':True,'skips':0}
case('actual-failed-lease-baseline-and-identical-three-passing-tests',baseline)

def ledger():
    current=bind(rust_path);build=bind(build_path)
    prior_path=Path('artifacts/r10-architecture/rust-regression/run-dMCzvu/result.json')
    prior=read(prior_path);hashes[str(prior_path)]=digest(prior_path)
    rows=lambda r:{(i,c['name']):c['status'] for i,run in enumerate(r['runs']) for c in run['cases']}
    old,new=rows(prior),rows(current)
    assert len(old)==991 and len(new)==994
    assert all(new[k]==v for k,v in old.items()), 'ORIGINAL_IDENTITY_OR_STATUS_CHANGED'
    added={k:v for k,v in new.items() if k not in old}
    assert len(added)==3 and all('::r16_ui_replacement_' in k[1] and v=='ok' for k,v in added.items())
    assert sum(v=='ok' for v in new.values())==882
    assert len(current['ignored'])==112 and all(run['exit']==0 for run in current['runs'])
    assert all(not s['failed'] and not s['filtered'] for run in current['runs'] for s in run['summaries'])
    assert Path(build['cases'][0]['details']['currentRust']).resolve()==rust_path.resolve()
    return {'total':994,'passed':882,'originalIgnoredUnaccepted':112,'original991IdentitiesAndStatusesPreserved':True,
            'ReleaseBuild':'CURRENT','qualification':'NOT_RUN'}
case('full-current-Rust-and-Release-preserve-all-original991-identities',ledger)

def windows():
    transitions=0;failures=0;gpu=[];dpis=[];receipts=[]
    for index,path in enumerate(window_paths):
        gate=bind(path);assert len(gate['cases'])==(3 if index<2 else 2)
        for c in gate['cases']:
            r=read(c['details']['receipt']);root=Path(c['details']['receipt']).parent
            assert r['status']=='PASS' and not r['failures'] and not r['skips']
            assert r['dpi']==(1 if index%2==0 else 1.5)
            process=read(root/'process.json');assert process['exit']==0 and not process.get('error')
            raw=[]
            for line in (root/'stderr.txt').read_text(encoding='utf8').splitlines():
                try:e=json.loads(line)
                except ValueError:continue
                if e.get('kind')=='native-window-input-trace/1':raw.append(e)
            assert raw==r['trace'] and [e['sequence'] for e in raw]==list(range(len(raw)))
            assert not any(e['stage']=='trace-truncated' for e in raw)
            retired=[e for e in raw if e['stage']=='ui-retired']
            if 'mutation' in r:
                assert not retired, 'FAILED_ADMISSION_PUBLISHED_SUCCESSFUL_REPLACEMENT_RETIREMENT'
                assert r['expectedFailureExit']==1 and r['terminal']['nativeUiRetirement']['status']=='completed'
                assert r['terminal']['nativeUiRetirement']['after']['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
                failures+=1
            else:
                changes=[e for e in raw if e['stage']=='persistence']
                assert len(retired)==len(changes)==len(r['transitions'])==4
                assert len({e['details']['originSession'] for e in retired})==4
                assert all(isinstance(e['details']['originSession'],str) and isinstance(e['details']['requestId'],str) for e in retired)
                for i,(e,persist) in enumerate(zip(retired,changes)):
                    assert e['sequence']+1==persist['sequence'] and e['tick']==persist['tick']==0
                    owner=e['details']['retirement'];assert owner['status']=='completed'
                    before,after=owner['before'],owner['after']
                    assert not before['closed'] and after['closed']
                    assert before['glyphResidency']['entries']>0 and before['glyphResidency']['leasedEntries']>0
                    assert after['glyphResidency']=={'entries':0,'leasedEntries':0,'payloadBytes':0}
                    assert not after['retained'] and after['paintNodes']==0
                    assert before['dpi']==r['dpi']
                    title=next(n['text'] for n in before['retained'] if n['id']=='title')
                    assert title==('主场景 · 图像与输入' if i%2==0 else '新场景 · 图像与输入')
                    assert isinstance(owner['gpuCacheEntriesRetired'],int) and owner['gpuCacheEntriesRetired']>0
                    gpu.append(owner['gpuCacheEntriesRetired']);receipts.append(e['details']['requestId'])
                transitions+=len(retired);dpis.append(r['dpi'])
    assert transitions==8 and failures==8
    return {'actualDPI':dpis,'sameParentReplacements':transitions,'CPUOwnersRetiredWithZeroLeases':8,
            'derivedGPUCacheEntriesRetiredPerTransition':gpu,'requestIds':receipts,'separateOriginalAndInstrumentedResourceFailurePaths':8,
            'driverResidency':'NOT_MEASURED','30cycleQualification':'NOT_RUN'}
case('eight-real-window-replacements-and-eight-terminal-resource-paths',windows)
base=Path('artifacts/engine-functional/r16-player-ui-retirement-evidence');base.mkdir(parents=True,exist_ok=True)
out=Path(tempfile.mkdtemp(prefix='run-',dir=base))
report={'status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL','cases':cases,'hashes':hashes,'qualification':'NOT_RUN',
        'scope':'Current UI2 scene replacement ownership and original test preservation; no full-round,30cycle or driver-memory claim'}
(out/'result.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf8')
print(json.dumps({'status':report['status'],'receipt':str(out/'result.json'),'cases':cases}))
sys.exit(0 if report['status']=='PASS' else 1)
