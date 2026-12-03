"""Register verified product work without promoting frozen original criteria."""
import copy
import hashlib
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
def save(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
p=Path(sys.argv[1]).resolve();r=read(p);out=p.parent
assert r['status']=='PASS_PRODUCT_REPAIR_NOT_PERFORMANCE' and r['summary']['gateCases']==6
for name,h in r['bindings'].items():assert sha(name)==h,name
protected=read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for name,h in protected.items():assert sha(ROOT/name)==h,name
entry=dict(**ref(p),status=r['status'],summary=r['summary'],qualification='NOT_RUN',formalAdmission=False)
next_action='Projected frustum repair complete: unchanged actual static main/shadow matrix work2048→0,6gate cases,4exact720p original-renderer pixel pairs, real context restore and zero retained GL owners. Stop this repair. Next address an original delivery blocker: complete full-frame/presentation/input association and a bounded current-candidate performance comparison, or independent active/control memory calibration with engineering-supported retained-capacity bounds. Do not start another renderer micro-optimization from sampled attribution alone. No unchanged12600draw/39cycle/60minute rerun. Preserve600/3600/3repetitions for numerical qualification and deferred administrator GPU/second-output decisions.'

def supplement(v):
    if isinstance(v,dict):
        if 'currentSourceApplicability' in v:
            v['previousSourceApplicability']=v['currentSourceApplicability'];v['currentSourceApplicability']=ref(p)
        for child in list(v.values()):supplement(child)
    elif isinstance(v,list):
        for child in v:supplement(child)

modified={}
for rel in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    target=ROOT/rel;v=read(target);before=target.read_bytes();formal=copy.deepcopy(v.get('formalProgress'))
    cases=[(c['id'],c.get('formalStatus'),c.get('independentConstructionStatus')) for c in v.get('cases',[])]
    supplement(v);v['currentProjectedFrustumRepair']=entry
    if 'deliveryFocus' in v:
        focus=v['deliveryFocus'];closure=v['deliveryClosure'];assert focus['r17ExecutedOriginalCriteria']==23 and focus['r18ExecutedOriginalCriteria']==17
        focus['nextAction']=closure['nextExecutable']=next_action;closure['latestCompleted']=entry
        focus['currentProjectedFrustumRepair']=entry
        focus['alreadyCompletedDoNotRepeat'].append('投影视锥复用修复：实际1024静态对象主/阴影视图不变输入的重复矩阵乘法2048→0；6项回归和真实720p视口4组逐字节画面对照通过，设备恢复后重建、关闭后GL归零。此为工作量/正确性，不是整帧性能资格。')
        focus['priorityOrder'][2]['currentProjectedFrustumRepair']=entry
        focus['priorityOrder'][2]['missingDevelopment']='720p连续绘制/提交采集和投影视锥重复计算修复已完成。仍需完整帧/呈现/物理输入来源接线与观察器/参考机资格，按当前候选判断端到端预算；只有已重现超预算路径触发进一步性能修复。R17入口尾延迟和内存资格另计。'
        closure['executionPriority']=copy.deepcopy(focus['priorityOrder'])
        v['rules'].append('2026-10-17 actual720p profile led to a bounded product repair: private numeric versions avoid projection multiplication before unchanged frustum hits. Original cache tests and real672drawable/32controller pixel/context/lifetime checks pass. Work counts and pixels do not qualify60Hz. Preserve existing renderer line1230 lint finding and all preflight failures; no formal or original-case promotion.')
    elif rel.endswith('R17-INDEPENDENT-CONSTRUCTION-STATUS.json'):
        v['currentFunctionalCaseSummary']['sourceApplicability']=r['sourceApplicability']['review']
        v['next'][0]=next_action
    else:
        v['nextProjectedFrustumDeliveryAction']=next_action
    assert v.get('formalProgress')==formal
    assert [(c['id'],c.get('formalStatus'),c.get('independentConstructionStatus')) for c in v.get('cases',[])]==cases
    (out/('before-'+target.name)).write_bytes(before);save(target,v);modified[rel]=sha(target)
for name,h in protected.items():assert sha(ROOT/name)==h,name
assert not (out/'registration.json').exists()
registration=dict(status='REGISTERED_PRODUCT_REPAIR_NO_CASE_PROMOTION',entry=entry,modified=modified,protected=protected,
    formalProgress='33/48',r17='23/24',r18='17/24',formalTasksPromoted=[],originalCasesPromoted=[],qualification='NOT_RUN',formalAdmission=False)
save(out/'registration.json',registration);print(json.dumps(dict(registration=ref(out/'registration.json'))))
