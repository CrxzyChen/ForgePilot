"""Keep partial compositor association explicit in the delivery queue."""
import copy
import hashlib
import json
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[2]
def read(p):return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def save(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
p=Path(sys.argv[1]).resolve();r=read(p);out=p.parent
assert r['status']=='PASS_SCOPED_ASSOCIATION_PARTIAL_COVERAGE'
assert r['summary']['markedDraws']==365 and r['summary']['drawsWithReportedDisplayFeedback']==308 and r['summary']['controls']==20
for name,h in r['bindings'].items():assert sha(name)==h,name
protected=read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for name,h in protected.items():assert sha(ROOT/name)==h,name
entry=dict(path=str(p),sha256=sha(p),status=r['status'],summary=r['summary'],qualification='NOT_RUN',formalAdmission=False)
action='Current ordinary720p mixed trace collected once and closed normally.365marked draws:308source-supported main-frame/surface/display-feedback scheduling chains,57strict microsecond-boundary gaps.20negative controls pass. Do not repeat this capture or claim pixel/physical/full-frame qualification. Next close the content-identity link between successful WebGL draw and the compositor resource/main-frame transfer, and resolve57scope boundaries from lossless timestamps or explicit execution identity. Keep all forked/origin-surface cases, no-update/dropped rows and default/observed overhead separate. Independent memory calibration remains unresolved; no fitted tolerance or unchanged long workload rerun. Administrator GPU capture/second audio output stay deferred.'
modified={}
for rel in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    target=ROOT/rel;v=read(target);before=target.read_bytes();formal=copy.deepcopy(v.get('formalProgress'))
    cases=copy.deepcopy(v.get('cases',v.get('originalCases')))
    v['currentDrawCompositorAssociation']=entry
    if 'deliveryFocus' in v:
        focus=v['deliveryFocus'];closure=v['deliveryClosure']
        assert focus['r17ExecutedOriginalCriteria']==23 and focus['r18ExecutedOriginalCriteria']==17
        focus['nextAction']=closure['nextExecutable']=action;closure['latestCompleted']=entry
        focus['priorityOrder'][2]['currentDrawCompositorAssociation']=entry
        focus['priorityOrder'][2]['missingDevelopment']='普通720p混合预设已有308条主帧/surface/display反馈调度关联；仍缺实际画布内容身份、57条微秒边界记录的无歧义关联、完整帧/物理输入和观察器/参考机资格。内存校准另计。'
        closure['executionPriority']=copy.deepcopy(focus['priorityOrder'])
        focus['alreadyCompletedDoNotRepeat'].append('当前720p混合预设8秒合成关联采集：365标记绘制、308调度/反馈关联、57明确未关联；20反例检查通过，744有序提交与11进程退休。禁止重复采集或将部分关联当呈现内容/整帧资格。')
        item=next(x for x in v['queue'] if x['id']=='studio-frame-commit-association')
        item['currentDrawCompositorAssociation']=entry;item['status']='PARTIAL_COMPOSITOR_ASSOCIATION_CONTENT_AND_QUALIFICATION_OPEN';item['firstAction']=action
        v['rules'].append('2026-10-17 current ordinary720p compositor trace: exact main-frame IDs and source-reviewed nested generate/submit scopes establish308of365scheduling chains. Reporter original BeginFrame surface must not be mistaken for actual display aggregation.57strict timestamp-boundary gaps stay incomplete. Missing-aggregation negative control caught accidental defaultdict insertion that could invent feedback; corrected lookup and all20controls pass. No product edits, original-case or formal promotion, administrator capture or physical-input claim.')
    elif rel.endswith('R17-INDEPENDENT-CONSTRUCTION-STATUS.json'):v['next'][0]=action
    else:v['nextDrawCompositorAction']=action
    assert v.get('formalProgress')==formal and v.get('cases',v.get('originalCases'))==cases
    (out/('before-'+target.name)).write_bytes(before);save(target,v);modified[rel]=sha(target)
for name,h in protected.items():assert sha(ROOT/name)==h,name
registration=dict(status='REGISTERED_PARTIAL_ASSOCIATION_NO_CASE_PROMOTION',entry=entry,modified=modified,protected=protected,formalProgress='33/48',
    r17='23/24',r18='17/24',formalTasksPromoted=[],originalCasesPromoted=[],qualification='NOT_RUN',formalAdmission=False)
assert not (out/'registration.json').exists();save(out/'registration.json',registration)
print(json.dumps(dict(path=str(out/'registration.json'),sha256=sha(out/'registration.json'))))
