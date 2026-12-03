"""Independently reconcile raw native counters and the observed control lifecycle."""
import argparse
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
parser=argparse.ArgumentParser();parser.add_argument('--source',required=True);parser.add_argument('--bundled',required=True);args=vars(parser.parse_args())
def read(p):return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):return hashlib.sha256((ROOT/p).read_bytes()).hexdigest()
def ref(p):return dict(path=str((ROOT/p).resolve()),sha256=sha(p))
def lines(p):return [json.loads(line) for line in (ROOT/p).read_text(encoding='utf8').splitlines()]
cases=[];reports={}
for mode,p in args.items():
    report=read(p);base=(ROOT/p).parent
    assert report['identity']=='r17-control-memory-baseline/1' and report['mode']==mode and report['status']=='RECORDED'
    assert report['changedInputs']==[]
    for file,h in {**report['hashes'],**report['artifactHashes']}.items():assert sha(file)==h,file
    actor=read(report['actorReceipt']['path']);assert sha(report['actorReceipt']['path'])==report['actorReceipt']['sha256']
    assert actor['status']=='PASS' and len(actor['cases'])==4 and all(c['status']=='PASS' for c in actor['cases'])
    assert actor['failures']==actor['skips']==actor['changedInputs']==[]
    for file,h in {**actor['hashes'],**actor['artifactHashes']}.items():assert sha(file)==h,file
    raw=lines(base/'samples.jsonl');products=read(base/'product-timeline.json');owner=read(base/'owner.json')
    product_by_slot={s['slot']:s for s in products};assert len(product_by_slot)==len(products)
    assert len(raw)==report['coverage']['samples'] and raw[0]['slot']==0
    launches=[e for e in lines(base/'process-events.jsonl') if e['kind']=='mcp-spawn']
    closes=[e for e in lines(base/'process-events.jsonl') if e['kind']=='mcp-close']
    assert len(launches)==len(closes)==len(report['controls'])==3
    for e in launches:
        assert e['pid']>0 and e['beforeUnixMs']<=e['afterUnixMs']
        assert e['args'][-2]=='--project'
        c=[c for c in closes if c['pid']==e['pid']];assert len(c)==1 and c[0]['code']==0 and c[0]['signal'] is None
    keys=set(report['observedProductOwnerKeys']);observed={};unavailable=[];late=[];long=[];tree_peaks=[];missing_slots=[];previous=-1
    for r in raw:
        slot=r['slot'];assert slot>previous
        if slot>previous+1:missing_slots.append(dict(firstSlot=previous+1,count=slot-previous-1))
        previous=slot
        assert r['dueNs']==raw[0]['dueNs']+slot*100_000_000 and r['endedNs']>=r['startedNs']
        if r['startedNs']-r['dueNs']>100_000_000:late.append(slot)
        if r['endedNs']-r['startedNs']>100_000_000:long.append(slot)
        if r['sample']['status']!='MEASURED':unavailable.append(slot);continue
        s=r['sample']['observation'];assert (s['rootPid'],s['rootBirth'])==(owner['pid'],owner['birth'])
        by_key={f"{v['pid']}:{v['birthFileTime100ns']}":v for v in s['processes']};assert len(by_key)==len(s['processes'])
        assert all(v['pid']!=owner['pythonObserverPid'] for v in s['processes'])
        assert s['rssBytes']==sum(v['rssBytes'] for v in s['processes']) and s['privateBytes']==sum(v['privateBytes'] for v in s['processes'])
        assert int(s['beforeUnixNs'])<=int(s['afterUnixNs'])
        tree_peaks.append(s['rssBytes'])
        for key,v in by_key.items():observed.setdefault(key,[]).append(dict(slot=slot,**v))
        selected=product_by_slot[slot];assert set(selected['processKeys'])==set(by_key)&keys
        assert selected['rssBytes']==sum(by_key[k]['rssBytes'] for k in selected['processKeys'])
        assert selected['privateBytes']==sum(by_key[k]['privateBytes'] for k in selected['processKeys'])
    coverage=report['coverage'];assert unavailable==coverage['unavailable'] and late==coverage['late'] and long==coverage['overlong'] and missing_slots==coverage['skips']
    assert coverage['status']==('COMPLETE_SAMPLED_WINDOW' if not(unavailable or late or long or missing_slots) else 'INCOMPLETE')
    assert report['sampledProductTreePeak']==max(products,key=lambda s:s['rssBytes'])
    assert report['sampledOwnedActorTreePeak']==max(tree_peaks)
    for control in report['controls']:
        key=f"{control['pid']}:{control['birth']}";assert key in keys
        values=observed[key];assert control['rssPeak']==max(v['rssBytes'] for v in values) and control['privatePeak']==max(v['privateBytes'] for v in values)
        assert values[0]['slot']==control['firstSlot'] and values[-1]['slot']==control['lastSlot']
        lifetime=None if any(v['lifetimeRssPeakStatus']!='AVAILABLE' for v in values) else max(v['peakRssBytes'] for v in values)
        assert lifetime==control['lifetimePeak']
        e=control['launch'];birth_ms=(int(control['birth'])-116444736000000000)/10000
        assert e['pid']==control['pid'] and e['beforeUnixMs']-1<=birth_ms<=e['afterUnixMs']+1
        assert next(v for v in values if v['pid']==control['pid'])['parent']==owner['pid']
    assert products[-1]['processKeys']==[] and products[-1]['rssBytes']==products[-1]['privateBytes']==0
    assert report['retirement']['status']=='OBSERVED_OWNERS_RETIRED' and report['retirement']['lastSlot']==raw[-1]['slot']
    assert report['retirement']['elapsedMs']<=15000
    cases.extend([dict(id=mode+'-actual-actor-functional-coverage',status='PASS'),dict(id=mode+'-native-coherent-counter-reconciliation',status='PASS'),dict(id=mode+'-birth-bound-mcp-identities-and-natural-retirement',status='PASS')])
    reports[mode]=dict(receipt=ref(p),actorReceipt=report['actorReceipt'],coverage=coverage,controls=report['controls'],controlPeakScope=report['controlPeakScope'],sampledProductTreePeak=report['sampledProductTreePeak'],observedOwners=len(keys),retirement=report['retirement'],observerCpuMs=report['observerCpuMs'],elapsedMs=report['elapsedMs'])
parent=ROOT/'artifacts/engine-functional/r17-control-memory-record';parent.mkdir(parents=True,exist_ok=True);out=Path(tempfile.mkdtemp(prefix='record-',dir=parent))
record=dict(identity='r17-control-memory-record/1',status='RAW_MEMORY_AND_LIFECYCLE_RECONCILED_NOT_FULL_QUALIFICATION',recorder=ref(Path(__file__)),profile=ref('docs/testing/R17-CONTROL-MEMORY-BASELINE-v1.json'),policy=ref('docs/design/ENGINE-ACCEPTANCE-POLICY-v2.json'),reports=reports,cases=cases,
            functional='PASS_SCOPED_ORIGINAL_ACTOR',workloadCapacity='SCOPED_SAMPLED_CONTROL_PEAK_AND_OBSERVED_RETIREMENT',performanceQualification='NOT_RUN',
            limitations=['Finite100ms native snapshot windows can miss short-lived workers or spikes. Coverage gaps, if present, remain explicit.', 'MCP controls are individually bound by the original1GiB limit; child/tree counters have not inherited a new1GiB budget.', 'All reported observed MCP descendants retire; allocation-level retirement and unsampled children are not inferred. The15s window observes normal idle service exit and does not replace or qualify the original2s cancellation requirement.', 'Observer overhead lacks an independent paired qualification; the owned actor includes source-human control and esbuild observer work, separately from the MCP product tree.', 'No JS/external/GPU allocation attribution, post-warm growth calibration, bounded-retention qualification, internal phase partition or100x3tail qualification.'],
            next='Complete independent observation-overhead and retention calibration using fixed real workload and per-owner phase boundaries; add internal phase attribution and policy100x3tail profiles. Preserve R16 deferral and full original R17/R18 scope.',
            formalProgress=dict(accepted=33,total=48),formalAdmission=False,qualification='NOT_RUN')
target=out/'record.json';target.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
status_path=ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json';before=status_path.read_bytes();(out/'status-before.json').write_bytes(before)
status=json.loads(before);status['currentControlMemoryBaseline']=ref(target);status_path.write_text(json.dumps(status,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(record=str(target),checks=len(cases),formalProgress='33/48')))
