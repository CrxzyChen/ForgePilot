"""Register one executed original criterion, preserving formal dependencies."""
import copy
import hashlib
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as stream: return hashlib.file_digest(stream,'sha256').hexdigest()
def ref(p): return dict(path=str(Path(p).resolve()),sha256=sha(p))
def save(p,v): Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

path=Path(sys.argv[1]).resolve(); report=read(path); out=path.parent
assert report['case']=='P89-02-C1' and report['status']=='PASS'
assert report['summary']['originalCriteria']==report['summary']['passed']==20
assert report['failures']==report['skips']==report['changedInputs']==[]
assert len(report['corruptionControls'])==22
for p,h in report['bindings'].items(): assert sha(p)==h,p
protected=read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for p,h in protected.items(): assert sha(ROOT/p)==h,p
entry=dict(**ref(path),status='PASS_CURRENT_WHOLE_FUNCTIONAL_SCOPE',case='P89-02-C1',summary=report['summary'],qualification='NOT_RUN',formalAdmission=False)
next_action=(
    'P89-02-C1 is complete for the original frozen functional scope:20criteria pass,0failures,0required skips, current source/binary/tool/project evidence. '
    'Do not repeat these unchanged functional suites. Keep the candidate fixed and address the earliest remaining executable qualification gap: '
    'independent active/control memory calibration with engineering retained-capacity bounds, then R17 entry/category tail qualification and R18 complete720p frame/input/observer evidence. '
    'Only a measured delivery failure justifies a product fix. Do not fit tolerances to a passing result or replace full-frame qualification with CPU fragments. '
    'Administrator GPU capture, second physical audio output and unavailable native192DPI remain separate external conditions; do not prompt again. '
    'Formal admission still follows R16→R17→R18; no install or publication.'
)
modified={}
for rel in ['docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/ENGINE-DELIVERY-QUEUE-v1.json']:
    target=ROOT/rel; before=target.read_bytes(); value=read(target)
    formal=value.get('formalProgress'); formal_cases=[(c['id'],c['formalStatus']) for c in value.get('cases',[])]
    value['currentWholeFunctionalAcceptance']=entry
    if 'deliveryFocus' in value:
        focus=value['deliveryFocus'];closure=value['deliveryClosure']
        assert focus['r17ExecutedOriginalCriteria']==22 and focus['r18ExecutedOriginalCriteria']==17
        focus['r17ExecutedOriginalCriteria']=23;focus['currentWholeFunctionalAcceptance']=entry
        focus['nextAction']=closure['nextExecutable']=next_action
        priority=focus['priorityOrder'][0];assert priority['cases']==['P89-02-C1']
        priority.update(state='COMPLETE_SCOPED_FUNCTIONAL',current=entry,missingDevelopment='无；原20项功能、负例和生命周期断言已在当前候选核验。性能资格另计。')
        focus['priorityOrder'][3]['cases'].remove('P89-02-C1')
        closure['executionPriority']=copy.deepcopy(focus['priorityOrder']);closure['latestCompleted']=entry
        remaining=next(r for r in closure['remainingAcceptance'] if r['round']=='R17')
        assert remaining['cases']==['P89-02-C1','P89-02-C2']
        remaining.update(cases=['P89-02-C2'],scopedExecuted=23,missing=[
            'Whole-round workload, capacity and numerical performance qualification remains incomplete.',
            'Formal R16 dependency and separate owner confirmation remain. Current functional C1 and reporting C3/C4 scopes are complete.'])
        closure['whyUnchanged'].append('R17 P89-02-C1 now passes all20applicable original criteria with current evidence and no failures/skips. Scoped progress is23/24. Formal33/48 is unchanged because R16 and numerical qualification remain unaccepted.')
        item=next(r for r in value['queue'] if r['id']=='original-case-closure')
        item.update(firstAction=next_action,currentExecutedOriginalCriteria=23,currentEvidence=entry,currentWholeFunctionalAcceptance=entry)
        focus['alreadyCompletedDoNotRepeat'].append('P89-02-C1当前候选整轮功能验收：20原案例、139底层门禁案例和18GUI断言；56审批/取消/恢复边界案例已补验。无相关变化不重跑。')
    else:
        summary=value['currentFunctionalCaseSummary'];assert summary['totalExecutedOriginalCases']==22
        summary.update(totalExecutedOriginalCases=23,remainingOriginalCases=['P89-02-C2'],wholeFunctionalCaseExecuted=1,
            sourceApplicability='Current whole functional acceptance verifies20original first-five-task criteria. Every selected live functional gate has exact current source hashes; changed approval/lifetime/recovery dependencies were reexecuted. Historical failure/fixture/sampling baselines retain their declared historical scope. C3/C4 report scopes are not performance qualification.')
        case=next(c for c in value['cases'] if c['id']=='P89-02-C1')
        assert case['independentConstructionStatus']=='NOT_RUN'
        case.update(independentConstructionStatus='PASS_CURRENT_WHOLE_FUNCTIONAL_SCOPE',currentWholeFunctionalAcceptance=entry)
        case['support'].append('currentWholeFunctionalAcceptance')
        current_contract=read(report['contractRecord']['path'])
        task_fields={'P87-01':'currentContractAdmission','P87-02':'currentBaselineAssembly','P88-01':'currentAuthoringFunctionalAssembly','P88-02':'currentDiagnosticFunctionalAssembly','P89-01':'currentIntegrationFunctionalAssembly'}
        for task,field in task_fields.items():
            previous=value[field]
            receipt=report['contractRecord'] if task=='P87-01' else ref(out/(task+'.json'))
            value[field]=dict(**receipt,task=task,cases=4,status='PASS_CURRENT_ORIGINAL_CRITERION_SCOPE',
                previousEvidence=previous,wholeFunctionalReview=ref(path),qualification='NOT_RUN',formalAdmission=False)
        for original in report['cases']:
            row=next(c for c in value['cases'] if c['id']==original['id'])
            row['previousIndependentConstructionStatus']=row['independentConstructionStatus']
            row['independentConstructionStatus']='PASS_CURRENT_ORIGINAL_CRITERION_SCOPE'
            receipt=current_contract['raw'] if row['task']=='P87-01' else ref(out/(row['task']+'.json'))
            row['currentCriterionExecution']=dict(**receipt,resultPointer='/cases/'+str(int(row['id'].rsplit('C',1)[1])-1),wholeFunctionalReview=ref(path),qualification='NOT_RUN',formalAdmission=False)
        for row in value['independentTaskReadiness']['tasks']:
            row['previousReceipt']=row['receipt']
            row['receipt']=report['contractRecord']['path'] if row['task']=='P87-01' else str(out/(row['task']+'.json'))
        value['next'][0]=next_action
    assert value.get('formalProgress')==formal
    assert [(c['id'],c['formalStatus']) for c in value.get('cases',[])]==formal_cases
    (out/('before-'+target.name)).write_bytes(before);save(target,value);modified[rel]=sha(target)
for p,h in protected.items(): assert sha(ROOT/p)==h,p
registration=dict(status='REGISTERED_ONE_ORIGINAL_FUNCTIONAL_CRITERION',entry=entry,originalCasesPromoted=['P89-02-C1'],
    formalTasksPromoted=[],formalProgress='33/48',r17ScopedCriteria=23,r18ScopedCriteria=17,modified=modified,protected=protected,
    qualification='NOT_RUN',formalAdmission=False)
assert not (out/'registration.json').exists();save(out/'registration.json',registration)
print(json.dumps(dict(registration=ref(out/'registration.json'),formalProgress='33/48',r17ScopedCriteria='23/24',remainingR17=['P89-02-C2'])))
