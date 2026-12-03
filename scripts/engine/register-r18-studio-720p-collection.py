"""Record geometry-bound collection without promoting original criteria."""
import copy
import hashlib
import json
from pathlib import Path
import sys
ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return dict(path=str(Path(p).resolve()),sha256=sha(p))
def save(p,v):Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
path=Path(sys.argv[1]).resolve();r=read(path);out=path.parent
assert r['status']=='PASS_GEOMETRY_BOUND_CONTINUOUS_COLLECTION' and r['summary']['draws']==12600
assert r['summary']['originalLedgerControls']==54 and r['summary']['newRawGeometryControls']==21
for p,h in r['bindings'].items():assert sha(p)==h,p
protected=read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for p,h in protected.items():assert sha(ROOT/p)==h,p
entry=dict(**ref(path),status=r['status'],summary=r['summary'],qualification='NOT_RUN',formalAdmission=False)
next_action='Current ordinary Studio geometry-bound continuous collection is complete on2d/3d/mixed:12600draws with contiguous independent commit ledgers and normal retirement. Do not repeat this functional collection. Next resolve actual draw-to-presentation/fullframe/physical-input source association and observer/reference-machine admission, or another independent original-case gap that can close while administrator GPU capture is deferred. Preserve600/3600/3repetitions for numerical qualification. Independent memory calibration still lacks an engineering-supported tolerance; no fitted tolerance, unchanged39cycle/60minute repeat, release or device prompt.'
def supplement(v):
    if isinstance(v,dict):
        if 'currentSourceApplicability' in v:
            v['previousSourceApplicability']=v['currentSourceApplicability'];v['currentSourceApplicability']=ref(path)
        for child in list(v.values()):supplement(child)
    elif isinstance(v,list):
        for child in v:supplement(child)
modified={}
for rel in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    target=ROOT/rel;v=read(target);before=target.read_bytes();formal=copy.deepcopy(v.get('formalProgress'));cases=[(c['id'],c.get('formalStatus'),c.get('independentConstructionStatus')) for c in v.get('cases',[])]
    supplement(v);v['currentStudioGeometryCollection']=entry
    if 'deliveryFocus' in v:
        focus=v['deliveryFocus'];closure=v['deliveryClosure'];assert focus['r17ExecutedOriginalCriteria']==23 and focus['r18ExecutedOriginalCriteria']==17
        focus['nextAction']=closure['nextExecutable']=next_action;closure['latestCompleted']=entry
        focus['currentStudioGeometryCollection']=entry
        focus['alreadyCompletedDoNotRepeat'].append('当前3预设真实720p连续采集：12600绘制、逐次几何检查、独立提交账本和正常退休；16定向、21原观察器、54原账本反例与21几何记录反例通过。此为采集能力，不是呈现/GPU/输入或数值资格。')
        priority=focus['priorityOrder'][2];priority['currentStudioGeometryCollection']=entry
        priority['missingDevelopment']='当前720p连续绘制/提交采集已完成。仍缺实际绘制到呈现关联、完整帧/GPU/物理输入来源及观察器/参考机资格；R17入口尾延迟和内存资格另计。'
        closure['executionPriority']=copy.deepcopy(focus['priorityOrder'])
        item=next(x for x in v['queue'] if x['id']=='studio-frame-commit-association');item['currentStudioGeometryCollection']=entry
        item['status']='GEOMETRY_BOUND_CONTINUOUS_COLLECTION_COMPLETE_PRESENTATION_QUALIFICATION_OPEN'
        v['rules'].append('2026-10-17 optional draw-observer geometry pin added after15controlled baseline failures. No geometry reads on default-off path. All3ordinary720p presets collected4200draws each with unchanged tick order and normal retirement. Preserve original21observer controls and54ledger corruption checks. Geometry-bound draws remain distinct from OS presents and physical input; no formal/case promotion.')
    elif rel.endswith('R17-INDEPENDENT-CONSTRUCTION-STATUS.json'):
        v['currentFunctionalCaseSummary']['sourceApplicability']='Previous whole-functional and UI applicability reviews retain their original epochs. Only the internal optional draw-observer geometry selection changed since the latest review. Default absence/legacy observation and21original controls pass; current3preset720pcollection supplies affected execution evidence. No compiler/command/approval/rollback/native change or fresh139-case claim.'
        v['next'][0]=next_action
    else:
        for c in v.get('cases',[]):
            if c['id'] in ['P90-02-C4','P91-02-C1','P92-01-C4']:c['currentStudioGeometryCollection']=entry
    assert v.get('formalProgress')==formal
    assert [(c['id'],c.get('formalStatus'),c.get('independentConstructionStatus')) for c in v.get('cases',[])]==cases
    (out/('before-'+target.name)).write_bytes(before);save(target,v);modified[rel]=sha(target)
for p,h in protected.items():assert sha(ROOT/p)==h,p
registration=dict(status='REGISTERED_GEOMETRY_BOUND_COLLECTION_NO_CASE_PROMOTION',entry=entry,modified=modified,protected=protected,formalProgress='33/48',r17='23/24',r18='17/24',formalTasksPromoted=[],originalCasesPromoted=[],qualification='NOT_RUN',formalAdmission=False)
assert not (out/'registration.json').exists();save(out/'registration.json',registration);print(json.dumps(dict(registration=ref(out/'registration.json'))))
