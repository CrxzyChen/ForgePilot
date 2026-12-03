"""Register scoped viewport evidence; preserve all formal task/case states."""
import copy
import hashlib
import json
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[2]
def read(p): return json.loads(Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    with Path(p).open('rb') as f: return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p): return dict(path=str(Path(p).resolve()),sha256=sha(p))
def save(p,v): Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

path=Path(sys.argv[1]).resolve(); record=read(path); out=path.parent
assert record['status']=='PASS_GEOMETRY_AND_UI_SCOPE'
assert record['summary']==dict(actual720pPresets=3,orderedTicksPerPreset=9,uiLayoutChecks=2,negativeControls=13)
assert record['failures']==record['skips']==[]
for p,h in record['bindings'].items(): assert sha(p)==h,p
protected=read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for p,h in protected.items(): assert sha(ROOT/p)==h,p
entry=dict(**ref(path),status=record['status'],summary=record['summary'],originalCases=record['originalCases'],qualification='NOT_RUN',formalAdmission=False)
previous=record['sourceApplicability']['previousWholeFunctional']['path']
next_action=(
    'Actual720p ordinary Studio preview is now available and verified on2d/3d/mixed; keep this candidate fixed. '
    'Next close the remaining current-candidate default/observed full-frame and input collection path at this actual geometry, '
    'preserving ordered commit and presentation identities. Existing short CPU phase results are not full-frame qualification. '
    'Independent active/control memory calibration still needs engineering retained-capacity justification before a numerical tolerance can be frozen; do not fit a passing tolerance or repeat unchanged39cycle/60minute runs. '
    'GPU administrator capture and second physical audio output remain deferred; native192DPI remains unavailable. No repeated prompts. '
    'Keep formal33/48 until original obligations and R16→R17→R18 dependencies pass; no installation or publication.'
)
def supplement(v):
    if isinstance(v,dict):
        if v.get('path')==previous and v.get('status')=='PASS_CURRENT_WHOLE_FUNCTIONAL_SCOPE':
            v['currentSourceApplicability']=ref(path)
            v['executionEpochNote']='Original139-case/18-GUI execution retained; the subsequent two-file preview UI change has targeted current geometry, interaction and source-applicability evidence.'
        for child in list(v.values()): supplement(child)
    elif isinstance(v,list):
        for child in v: supplement(child)

modified={}
for rel in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    target=ROOT/rel; value=read(target); before=target.read_bytes()
    formal=copy.deepcopy(value.get('formalProgress')); cases=[(c['id'],c.get('formalStatus')) for c in value.get('cases',[])]
    supplement(value); value['currentActualViewportGeometry']=entry
    if 'deliveryClosure' in value:
        focus=value['deliveryFocus']; closure=value['deliveryClosure']
        assert focus['r17ExecutedOriginalCriteria']==23 and focus['r18ExecutedOriginalCriteria']==17
        focus['currentActualViewportGeometry']=entry;closure['latestCompleted']=entry
        focus['nextAction']=closure['nextExecutable']=next_action
        focus['reasonFormalProgressIsFlat']='33/48 counts fully accepted tasks. R16 has3unfinished tasks; its formal dependency holds the6R17 and6R18 tasks. Scoped R17=23/24 and R18=17/24 are separate executed criteria, not15undeveloped task bodies.'
        closure['whyUnchanged']=[
            'Formal33/48 is30accepted R11–R15 tasks plus3R16 tasks. R16 still has3unfinished tasks;6R17 and6R18 formal tasks remain behind their original dependencies.',
            'R17 scoped23/24 includes executed whole-functional C1 and reporting C3/C4. Only C2 numerical/workload/capacity qualification remains; the preview UI delta has a separate current applicability review.',
            'R18 scoped17/24 leaves7original criteria covering methodology, residency/performance, full frame/input, default/observed equivalence and whole-round closure. Actual720p geometry is now verified but does not close those entire criteria.',
            'R16 still needs the deferred second physical audio endpoint, unavailable native192DPI integration scope, and full frame/input/memory qualification. Owner confirmation remains separate.'
        ]
        focus['alreadyCompletedDoNotRepeat'].append('真实720p预览路径：3预设、同会话9有序Tick、展开/恢复不重建、960宽及150%UI缩放键盘操作、13反例通过。只补剩余整帧/输入/观察器资格，不重跑已通过几何。')
        priority=focus['priorityOrder'][2]
        priority['currentActualViewportGeometry']=entry
        priority['missingDevelopment']='实际720p画布与普通展开/恢复路径已完成。仍缺R17各入口/类别尾延迟资格，以及R18当前构建默认/观察器完整链路、物理输入和CPU/GPU呈现关联；仅按实测缺陷继续修复。'
        closure['executionPriority']=copy.deepcopy(focus['priorityOrder'])
        next(r for r in value['queue'] if r['id']=='original-case-closure')['firstAction']=next_action
        value['rules'].append('2026-10-17 actual720p preview gap closed: preserve the original screen-space failure, stale-renderer test binding failure and incomplete Enter-driver failure. Current3presets pass real backing/drawing-buffer/screenshot geometry, same session/DOM restoration, small-window/150%UI keyboard checks and13negative controls. No original case promotion or performance claim.')
    elif rel.endswith('R17-INDEPENDENT-CONSTRUCTION-STATUS.json'):
        value['currentFunctionalCaseSummary']['sourceApplicability']='Whole-functional C1 retains its original20criteria/139gate/18GUI execution. Subsequent changes are exactly Workbench.tsx and styles.css for preview expansion/header layout; current three-preset geometry, same-component/session restoration and small-window/150%keyboard checks supplement it. All other21633bound inputs match. No functional suite was silently treated as reexecuted.'
        value['next'][0]=next_action
    else:
        for row in value.get('cases',[]):
            if row['id'] in record['originalCases']: row['currentActualViewportGeometry']=entry
    assert value.get('formalProgress')==formal
    assert [(c['id'],c.get('formalStatus')) for c in value.get('cases',[])]==cases
    (out/('before-'+target.name)).write_bytes(before);save(target,value);modified[rel]=sha(target)
for p,h in protected.items(): assert sha(ROOT/p)==h,p
preserved=[ROOT/f'artifacts/engine-functional/R18/actual-viewport-geometry/{name}/result.json' for name in ['run-rbd3D1','run-ihoDZy','run-HKvoR0']]
assert all(read(p)['status']=='FAIL' for p in preserved)
registration=dict(status='REGISTERED_SCOPED_GEOMETRY_NO_CASE_PROMOTION',entry=entry,modified=modified,protected=protected,
    preservedFailures=[ref(p) for p in preserved],formalProgress='33/48',r17ScopedCriteria='23/24',r18ScopedCriteria='17/24',
    originalCasesPromoted=[],formalTasksPromoted=[],qualification='NOT_RUN',formalAdmission=False)
assert not (out/'registration.json').exists();save(out/'registration.json',registration)
print(json.dumps(dict(registration=ref(out/'registration.json'),formalProgress='33/48',r17='23/24',r18='17/24')))
