"""Audit observed allocation pairing limits and independent usage-counter chains."""
import base64
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[2]
bindings={}


def sha(path):
    with Path(path).open('rb') as stream:
        return hashlib.file_digest(stream,'sha256').hexdigest()


def bind(path,expected=None):
    path=Path(path).resolve();digest=sha(path)
    assert expected is None or expected==digest,str(path)
    bindings[str(path)]=digest
    return path


def read(path):
    return json.loads(bind(path).read_text(encoding='utf8'))


def lifetime_coverage(rows):
    active, lifetimes, anomalies = {}, [], []
    for row in sorted(rows,key=lambda r:(r['timestamp'],r['index'])):
        v=row['values'];key=(v['pDxgAdapter'],v['hDevice'],v['hVidMmGlobalAlloc'])
        assert key[-1]!=0
        current=active.get(key)
        if row['opcode'] in [1,3]:
            if current:
                if row['opcode']==3 and current['first']['values']==v:
                    current['rundownCorroborations'].append(row['index'])
                else:
                    current['unambiguous']=False
                    current['conflictingStarts'].append(row['index'])
                    anomalies.append({'index':row['index'],'priorIndex':current['first']['index'],'reason':'OPEN_HANDLE_REUSED_OR_DUPLICATE_START'})
            else:
                current={'first':row,'last':None,'creationObserved':row['opcode']==1,'unambiguous':True,'conflictingStarts':[],'rundownCorroborations':[]}
                lifetimes.append(current);active[key]=current
        else:
            assert row['opcode']==2
            if current is None:
                anomalies.append({'index':row['index'],'reason':'STOP_WITHOUT_OBSERVED_OPEN'})
            else:
                current['last']=row
                first=current['first']['values']
                for field in ['hDxgGlobalAlloc','allocSize','PhysicalAdapterIndex']:
                    if first[field]!=v[field]:
                        current['unambiguous']=False
                        anomalies.append({'index':row['index'],'priorIndex':current['first']['index'],'reason':'STOP_METADATA_MISMATCH','field':field})
                del active[key]
    return {'lifetimes':lifetimes,'anomalies':anomalies,'openObservedGroups':len(active)}


def counter_chain(rows,old,new):
    rows=sorted(rows,key=lambda r:(r['timestamp'],r['index']))
    mismatches=[{'previous':a['index'],'next':b['index']} for a,b in zip(rows,rows[1:]) if a['values'][new]!=b['values'][old]]
    return {'records':len(rows),'firstIndex':rows[0]['index'],'lastIndex':rows[-1]['index'],
            'firstOld':rows[0]['values'][old],'lastNew':rows[-1]['values'][new],
            'peakObserved':max(r['values'][new] for r in rows),'continuityMismatches':mismatches}


gate_path=Path(sys.argv[1]).resolve();gate=read(gate_path);out=gate_path.parent
assert gate['status']=='PASS' and len(gate['cases'])==4
for path,digest in {**gate['hashes'],**gate['artifactHashes']}.items():bind(path,digest)
host_path=ROOT/'artifacts/engine-functional/r16-studio-wpr-window/export-retry-r5oqehkr/result.json'
host=read(host_path);assert host['status']=='PASS'
metrics=[p for p in host['metrics'] if p['type']=='GPU'];assert len(metrics)==1
pid=metrics[0]['pid'];identities=[]
for name in ['initialTree','warmTree','endTree','closedTree']:
    row=next(p for p in host[name]['processes'] if p['pid']==pid)
    assert row['status']=='MEASURED'
    identities.append(row['birthFileTime100ns'])
assert len(set(identities))==1
target=[];all_counts=Counter();target_counts=Counter();counter_rows=defaultdict(list)
for line in (out/'native/gpu-events.json-lines').open(encoding='utf8'):
    e=json.loads(line);values={p['name']:int.from_bytes(base64.b64decode(p['rawBase64'],validate=True),'little') for p in e['properties']}
    key=':'.join(str(e[k]) for k in ['provider','id','version','opcode','task']);all_counts[key]+=1
    if values.get('hProcessId',values.get('ProcessId'))!=pid:continue
    row={'index':e['index'],'timestamp':int(e['timestamp']),'task':e['task'],'opcode':e['opcode'],'values':values}
    target.append(row);target_counts[(e['task'],e['opcode'])]+=1
    if e['task'] in [219,223]:
        key=(e['task'],values['pDxgAdapter'],values['PhysicalAdapterIndex'],values['MemorySegmentGroup'])
        counter_rows[key].append(row)
native=read(out/'native/native-result.json');assert all_counts==Counter(native['groups'])
coverage=lifetime_coverage([r for r in target if r['task']==21])
chains=[]
for key,rows in sorted(counter_rows.items()):
    old,new=('OldUsage','NewUsage') if key[0]==219 else ('OldCommitment','Commitment')
    chains.append({'task':key[0],'adapter':str(key[1]),'physicalAdapterIndex':key[2],'segmentGroup':key[3],**counter_chain(rows,old,new)})
assert chains and all(not r['continuityMismatches'] for r in chains)

# Rejection/control vectors protect against silently converting missing frees
# or an interrupted counter chain into a retained-byte claim.
def example(index,opcode,size=4):
    return {'index':index,'timestamp':index,'task':21,'opcode':opcode,'values':{'pDxgAdapter':1,'hDevice':2,'hVidMmGlobalAlloc':3,'hDxgGlobalAlloc':4,'allocSize':size,'PhysicalAdapterIndex':0}}
recycled=lifetime_coverage([example(1,1),example(2,2),example(3,1),example(4,2)])
assert len(recycled['lifetimes'])==2 and not recycled['anomalies'] and recycled['openObservedGroups']==0
overlap=lifetime_coverage([example(1,1),example(2,1,8),example(3,2,8)])
assert not overlap['lifetimes'][0]['unambiguous'] and overlap['anomalies']
rundown=lifetime_coverage([example(1,3),example(2,2)])
assert not rundown['lifetimes'][0]['creationObserved']
orphan=lifetime_coverage([example(1,2)])
assert orphan['anomalies'][0]['reason']=='STOP_WITHOUT_OBSERVED_OPEN'
broken=counter_chain([{'index':1,'timestamp':1,'values':{'old':0,'new':4}},{'index':2,'timestamp':2,'values':{'old':5,'new':6}}],'old','new')
assert len(broken['continuityMismatches'])==1
detail=out/'allocation-coverage-raw.json'
detail.write_text(json.dumps({'targetPid':pid,'targetRecords':target,'coverage':coverage},indent=2)+'\n',encoding='utf8')
bind(detail);bind(__file__)
report={'identity':'r16-gpu-allocation-coverage/1','status':'PASS','qualification':'NOT_RUN',
        'cases':[{'id':x,'status':'PASS'} for x in ['exact-bound-export-and-sampled-pid-birth-role','all-record-cardinality-and-target-selection','independent-usage-commitment-counter-continuity','conservative-allocation-pairing-with-anomalies-retained','handle-reuse-rundown-orphan-and-counter-break-controls']],
        'target':{'pid':pid,'sampledBirth':identities[0],'sampledBoundaries':4,'role':'GPU','continuousBirthClaim':False},
        'targetEvents':len(target),'targetGroups':[{'task':k[0],'opcode':k[1],'count':v} for k,v in sorted(target_counts.items())],
        'counterChains':chains,'allocationPairing':{'observedGroups':len(coverage['lifetimes']),'openObservedGroups':coverage['openObservedGroups'],
            'closedUnambiguousGroups':sum(r['last'] is not None and r['unambiguous'] for r in coverage['lifetimes']),
            'anomalies':dict(Counter(r['reason'] for r in coverage['anomalies'])),'retainedBytes':'NOT_QUALIFIED'},
        'controls':5,'raw':str(detail),'bindings':bindings,
        'limits':'Historical short steady trace. Start/Stop/rundown and overlapping handles do not support summing unmatched starts as leaked bytes. Counter continuity is per reported adapter/index/segment and includes recording setup/teardown; adapters are opaque pending identity mapping. Usage/commitment are not processRSS or additive counters. SampledPIDbirth is not continuous lifetime proof. Current original84.30859375MiB FAIL and hardware/GPU timing gaps remain.'}
path=out/'allocation-coverage-analysis.json';path.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps({'analysis':str(path),'cases':len(report['cases']),'targetEvents':len(target),'counterChains':len(chains),'pairing':report['allocationPairing'],'bindings':len(bindings)}))
