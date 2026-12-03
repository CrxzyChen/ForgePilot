"""Register validated method repair without promoting numerical acceptance."""
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional/r16-lifecycle-trend'


def read(path):return json.loads(Path(path).read_text(encoding='utf-8-sig'))
def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def ref(path):return dict(path=str(Path(path).resolve()),sha256=sha(path))
def write(path,value):
    path=Path(path);temporary=path.with_suffix('.tmp')
    temporary.write_text(json.dumps(value,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');temporary.replace(path)


def main():
    evidence=dict(baseline=BASE/'baseline-oeoa8zoe/result.json',controls=BASE/'controls-ktoj958x/result.json',
                  realReview=BASE/'review-c446aaud/result.json',
                  originalAdapterControls=ROOT/'artifacts/engine-functional/r16-acceptance-v2/controls-ziitqe7t/result.json')
    rows={k:read(p) for k,p in evidence.items()}
    for row in rows.values():
        for p,h in row['hashes'].items():assert sha(ROOT/p)==h,p
    assert rows['baseline']['status']=='REPRODUCED_V1_INCOMPLETE_COHORT_REJECTION'
    assert rows['controls']['status']=='PASS' and rows['controls']['testsRun']==31
    assert not any(rows['controls'][k] for k in ['failures','errors','skips'])
    assert len(rows['controls']['tests'])==len(set(rows['controls']['tests']))==31
    assert rows['originalAdapterControls']['status']=='PASS' and len(rows['originalAdapterControls']['cases'])==25
    assert all(c['status']=='PASS' for c in rows['originalAdapterControls']['cases'])
    assert not rows['originalAdapterControls']['failures'] and not rows['originalAdapterControls']['skips']
    review=rows['realReview'];assert review['status']=='PASS_LIFECYCLE_METHOD_ONLY' and len(review['windows'])==6
    retired=[p for w in review['windows'] for p in w['lifecycleComparisons']]
    assert len(retired)==6 and len({(p['retirement']['pid'],p['retirement']['birth']) for p in retired})==3
    assert all(p['slopeMiBPerReopen'] is None and p['medianGrowthMiB'] is None for p in retired)
    previous=ROOT/'artifacts/engine-functional/r16-timeline-writer/reviewed-sq7xdn1s/registration.json'
    protected=read(previous)['protected']
    for p,h in protected.items():assert sha(ROOT/p)==h,p
    next_action=(
        'Lifecycle-aware bounded-trend v2 admission is implemented and verified:31controls include all20original assertions; '
        '25original R16adapter controls pass; the existing six-parent reference matrix independently proves the3finite SCM helpers '
        'responsible for6incomplete series. All original aggregate/permanent-process trends and bytes remain unchanged. '
        'Do not repeat this method repair, the unchanged six-parent matrix, completed functional journeys or six hour-long runs. '
        'Delivery priority is now the unresolved independent memory/capacity basis and ordinary720p complete-frame/input qualification. '
        'Review already collected owner/platform evidence for a defensible bound; positive active drift and idle noise cannot be fitted '
        'into a passing tolerance. If no independent basis exists, record that precise limitation and work on an evidenced product '
        'bottleneck or missing original frame/input assertion; do not substitute new paperwork, arbitrary tolerances or unrelated micro-optimizations. '
        'Only after a valid numeric basis is frozen may three separate qualification parents run. '
        'GPU administrator capture and second physical audio endpoint remain owner-deferred; native192DPI remains unavailable. '
        'Do not prompt or launch deferred captures. Formal33/48,R17scoped23/24,R18scoped17/24 stay unchanged; no installation/publication.')
    summary=dict(controls=31,originalAssertionsPreserved=20,adapterControls=25,realReferenceParents=6,
                 finiteHelpers=3,incompleteSeriesClassified=6,newCaptures=0,productRuntimeChanges=0,
                 numericTolerance=None,formalProgress='33/48',R17Scoped='23/24',R18Scoped='17/24')
    out=Path(tempfile.mkdtemp(prefix='registered-',dir=BASE))
    record=dict(identity='r16-lifecycle-trend-admission-current/1',status='PASS_METHOD_REPAIR_NUMERIC_BASIS_UNRESOLVED',
                originalCases=['P86-02-C2','P90-02-C4','P91-02-C3'],summary=summary,
                evidence={k:ref(p) for k,p in evidence.items()},previousRegistration=ref(previous),
                nextAction=next_action,source=ref(__file__),qualification='NOT_RUN',formalAdmission=False)
    write(out/'record.json',record)
    pointer=dict(**ref(out/'record.json'),status=record['status'],summary=summary,qualification='NOT_RUN',formalAdmission=False)
    def update(value):
        if isinstance(value,dict):return {k:update(v) for k,v in value.items()}
        if isinstance(value,list):return [update(v) for v in value]
        if isinstance(value,str) and value.startswith('The fixed V4 matrix is terminal and independently reviewed:'):return next_action
        return value
    changes=[]
    for name in ['ENGINE-DELIVERY-QUEUE-v1.json','R17-INDEPENDENT-CONSTRUCTION-STATUS.json','R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
        path=ROOT/'docs/testing'/name;before=path.read_bytes();(out/(name+'.before')).write_bytes(before)
        document=update(read(path));document['currentLifecycleTrendAdmission']=pointer
        if name=='ENGINE-DELIVERY-QUEUE-v1.json':
            for row in document['deliveryFocus']['priorityOrder']:
                if row['order']==2:
                    row['state']='INDEPENDENT_NUMERIC_BASIS_UNRESOLVED'
                    row['missingDevelopment']='六组参考和短命进程准入方法已完成；仍缺独立于观察到的正增长的数值依据。先明确资源/平台容量边界，再冻结容差并运行三个独立资格父进程。仅有证据的产品容量或生命周期缺陷触发修复。'
            for row in document['queue']:
                if row['id']=='bounded-memory-qualification':
                    row['firstAction']=next_action;row['currentLifecycleTrendAdmission']=pointer
        write(path,document)
        changes.append(dict(path=str(path),before=hashlib.sha256(before).hexdigest(),after=sha(path)))
    for p,h in protected.items():assert sha(ROOT/p)==h,p
    plan=read(ROOT/'docs/design/ENGINE-FUNCTIONAL-PLAN.json')
    assert sum(r['accepted'] for r in plan['rounds'])==33 and plan['fixedTaskCount']==48
    write(out/'registration.json',dict(status='REGISTERED_METHOD_ONLY',record=pointer,documents=changes,protected=protected,
                                     qualification='NOT_RUN',formalAdmission=False))
    print(json.dumps(dict(record=str(out/'record.json'),registration=str(out/'registration.json'),summary=summary)))


if __name__=='__main__':main()
