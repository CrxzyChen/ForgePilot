"""Reproduce the reported raw counter inconsistency without weakening RSS coverage."""
import ast
from copy import deepcopy
import hashlib
import importlib.util
import json
from pathlib import Path
import tempfile
import traceback

ROOT=Path(__file__).resolve().parents[2]
DIAGNOSTIC=ROOT/'artifacts/engine-functional/r16-cold-start-memory/snapshot-diagnostic-2gtjs9el/diagnostic.json'
BASE=ROOT/'artifacts/engine-functional/r16-cold-start-memory'
out=Path(tempfile.mkdtemp(prefix='peak-controls-',dir=BASE))


def load(name,path):
    spec=importlib.util.spec_from_file_location(name,path)
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m


reader_path=ROOT/'scripts/engine/owned-process-native-snapshot-v2.py'
observer_path=ROOT/'scripts/engine/observe-r16-owned-memory-timeline-v3.py'
reader=load('new_native_reader',reader_path)
observer=load('new_native_timeline',observer_path)
diagnostic=json.loads(DIAGNOSTIC.read_text(encoding='utf8'))
error=diagnostic['unavailable'][0][1]['error']
assert error.startswith('AssertionError(') and error.endswith(')')
raw=ast.literal_eval(error[len('AssertionError('):-1])['invalidNativeMemoryRows'][0]
assert raw['rssBytes']-raw['peakRssBytes']==4096
cases=[]


def case(name,fn):
    try:cases.append({'id':name,'status':'PASS','details':fn()})
    except Exception:cases.append({'id':name,'status':'FAIL','error':traceback.format_exc()})


def unmodified_current():
    rows=[deepcopy(raw)];reader.validate_current_rows(rows)
    assert rows[0]['lifetimeRssPeakStatus']=='INCONSISTENT_WITH_CURRENT_RSS'
    assert {k:v for k,v in rows[0].items() if k!='lifetimeRssPeakStatus'}==raw
    return {'rawRssBytes':raw['rssBytes'],'rawLifetimePeakBytes':raw['peakRssBytes'],'privateBytes':raw['privateBytes'],'clamped':False}


def sample(row,slot,kind='regular'):
    rows=[deepcopy(row)];reader.validate_current_rows(rows)
    return {'kind':kind,'slot':slot,'dueNs':slot*100000000,'startedNs':slot*100000000,'endedNs':slot*100000000+1000,
            'sample':{'status':'MEASURED','observation':{'rootPid':row['pid'],'rootBirth':row['birthFileTime100ns'],
                'rssBytes':row['rssBytes'],'privateBytes':row['privateBytes'],'processes':rows}}}


def separate_lifetime():
    summary=observer.Summary(raw['pid'],raw['birthFileTime100ns'])
    summary.add(sample(raw,0));later={**raw,'rssBytes':raw['rssBytes']-8192,'peakRssBytes':raw['rssBytes']+4096}
    summary.add(sample(later,1,'final'));result=summary.result('EXPLICIT_STOP')
    assert result['coverage']=='COMPLETE_SAMPLED_WINDOW'
    assert result['sampledTreeRssPeak']['bytes']==raw['rssBytes']
    assert result['sampledTreePrivateCommitPeak']['bytes']==raw['privateBytes']
    assert result['processes'][0]['osLifetimeRssPeakBytes'] is None
    assert result['processes'][0]['inconsistentLifetimePeakSamples']==1
    return result


def counter_rejections():
    for change in [{'birthFileTime100ns':'0'},{'rssBytes':-1},{'privateBytes':-1},{'peakRssBytes':-1}]:
        try:reader.validate_current_rows([{**raw,**change}])
        except AssertionError:continue
        raise AssertionError(f'Invalid input accepted:{change}')
    return {'invalidCases':4}


def availability_rejections():
    for kind in ['missing-current','wrong-birth','skipped-slot','late','overlong']:
        summary=observer.Summary(raw['pid'],raw['birthFileTime100ns']);row=sample(raw,0)
        if kind=='missing-current':row['sample']={'status':'NOT_RUN','error':'native query failed'}
        elif kind=='wrong-birth':row['sample']['observation']['rootBirth']='1'
        elif kind=='skipped-slot':row['slot']=1
        elif kind=='late':row['startedNs']=100000001;row['endedNs']=100000002
        elif kind=='overlong':row['endedNs']=100000001
        summary.add(row);summary.add(sample(raw,1,'final'))
        assert summary.result('EXPLICIT_STOP')['coverage']=='NOT_RUN',kind
    return {'coverageFailuresStillRejected':5}


def normal_peak():
    row={**raw,'peakRssBytes':raw['rssBytes']+4096};summary=observer.Summary(raw['pid'],raw['birthFileTime100ns'])
    summary.add(sample(row,0));summary.add(sample(row,1,'final'));result=summary.result('EXPLICIT_STOP')
    assert result['coverage']=='COMPLETE_SAMPLED_WINDOW'
    assert result['processes'][0]['osLifetimeRssPeakBytes']==row['peakRssBytes']
    assert result['sampledTreeRssPeak']['bytes']==row['rssBytes']
    return {'lifetimePeakAvailable':True,'rssUsesOnlyCurrentCounter':True}


case('reproduced-4096-byte-discrepancy-preserves-current-and-raw-peak',unmodified_current)
case('sampled-peak-valid-while-inconsistent-lifetime-peak-stays-unavailable',separate_lifetime)
case('invalid-current-counters-and-creation-identity-rejected',counter_rejections)
case('missing-identity-slot-timing-coverage-still-rejected',availability_rejections)
case('ordinary-consistent-lifetime-peak-remains-available',normal_peak)
inputs=[Path(__file__).resolve(),reader_path,observer_path,DIAGNOSTIC,reader.SOURCE,observer.ORIGINAL,
        ROOT/'docs/testing/R16-OWNED-MEMORY-TIMELINE-V3.json']
result={'identity':'r16-native-peak-availability-controls/1','status':'PASS' if all(c['status']=='PASS' for c in cases) else 'FAIL',
        'cases':cases,'skips':[],'qualification':'NOT_RUN','hashes':{str(p):hashlib.sha256(p.read_bytes()).hexdigest() for p in inputs}}
(out/'result.json').write_text(json.dumps(result,indent=2)+'\n',encoding='utf8')
print(json.dumps({'output':str(out/'result.json'),'status':result['status'],'cases':[{k:c[k] for k in ['id','status']} for c in cases]}))
raise SystemExit(result['status']!='PASS')
