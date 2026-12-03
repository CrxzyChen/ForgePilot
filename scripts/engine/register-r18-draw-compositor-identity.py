"""Record identity-based association without promoting delivery criteria."""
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
assert r['status']=='PASS_SCOPED_IDENTITY_REPAIR_WITH_TWO_TAIL_GAPS'
assert r['summary']['withReportedDisplayFeedback']==363 and r['summary']['previousGapsResolved']==55 and r['summary']['newCaptures']==0
for name,h in r['bindings'].items():assert sha(name)==h,name
content_path=out/'content-witness-review.json';content=read(content_path)
assert content['status']=='CONTENT_IDENTITY_NOT_OBSERVED_IN_CURRENT_TRACE'
assert sha(content['trace']['path'])==content['trace']['sha256']
for source in content['source']:assert sha(source['path'])==source['sha256']
protected=read(ROOT/'artifacts/engine-functional/r18-ik-candidate-windows/verified-a9_341nj/registration.json')['protected']
for name,h in protected.items():assert sha(ROOT/name)==h,name
entry=dict(**ref(p),status=r['status'],summary=r['summary'],contentWitnessReview=ref(content_path),qualification='NOT_RUN',formalAdmission=False)
action='Exact first-draw BeginFrame source/sequence now resolves55of57previous scope gaps without timestamps or recollection:363of365draws have scheduling/display-feedback chains; prior308independently agree. Stop this association repair. Two tail records lack originating reporter events and remain incomplete. Before another capture, establish actual game-canvas resource/content provenance (or a justified implementation/provenance argument covering export failure/reuse/coalescing); simply enabling blink preparation events is insufficient. A fixed1000ms post-marker trace tail is declared for future capture, outside the measurement bracket, never adaptive. No per-frame independent pixel-readback requirement is added. Preserve fullframe/GPU/input/observer and independent memory qualification gaps, deferred admin GPU/second output and formal33/48.'
modified={}
for rel in ['docs/testing/ENGINE-DELIVERY-QUEUE-v1.json','docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json','docs/testing/R18-INDEPENDENT-CONSTRUCTION-STATUS.json']:
    path=ROOT/rel;v=read(path);before=path.read_bytes();formal=copy.deepcopy(v.get('formalProgress'));cases=copy.deepcopy(v.get('cases',v.get('originalCases')))
    v['currentDrawCompositorIdentity']=entry
    if 'deliveryFocus' in v:
        focus=v['deliveryFocus'];closure=v['deliveryClosure'];assert focus['r17ExecutedOriginalCriteria']==23 and focus['r18ExecutedOriginalCriteria']==17
        focus['nextAction']=closure['nextExecutable']=action;closure['latestCompleted']=entry
        focus['priorityOrder'][2]['currentDrawCompositorIdentity']=entry
        focus['priorityOrder'][2]['missingDevelopment']='已用明确BeginFrame身份补齐55条关联，当前363/365，原308逐条一致；末尾2条缺报告仍未验证。剩余画布内容身份/导出成功与复用合并语义、完整帧/物理输入及观察器/参考机资格；内存校准另计。'
        closure['executionPriority']=copy.deepcopy(focus['priorityOrder'])
        focus['alreadyCompletedDoNotRepeat'].append('复用原始trace完成首次绘制身份关联：363/365、原308一致、新补55条，20反例通过；零新采集。末尾2条和画布内容来源仍未验证。不得重复解决时间边界或把多开blink类别视为资源身份。')
        item=next(x for x in v['queue'] if x['id']=='studio-frame-commit-association');item['currentDrawCompositorIdentity']=entry;item['firstAction']=action
        v['rules'].append('2026-10-17 exact first-draw BeginFrame source/sequence, anchored layer/source-frame identities and explicit surface events resolve55prior strict-scope gaps.363chains do not identify actual game-canvas resource content. Preserve2tail missing origins and all original raw records; no tolerance relaxation, new capture or original-case/formal promotion. A1second fixed feedback tail is only a future method selection, not executed evidence.')
    elif rel.endswith('R17-INDEPENDENT-CONSTRUCTION-STATUS.json'):v['next'][0]=action
    else:v['nextDrawCompositorAction']=action
    assert v.get('formalProgress')==formal and v.get('cases',v.get('originalCases'))==cases
    (out/('before-'+path.name)).write_bytes(before);save(path,v);modified[rel]=sha(path)
for name,h in protected.items():assert sha(ROOT/name)==h,name
assert not (out/'registration.json').exists()
record=dict(status='REGISTERED_IDENTITY_REPAIR_NO_CASE_PROMOTION',entry=entry,modified=modified,protected=protected,formalProgress='33/48',r17='23/24',r18='17/24',formalTasksPromoted=[],originalCasesPromoted=[],qualification='NOT_RUN',formalAdmission=False)
save(out/'registration.json',record);print(json.dumps(ref(out/'registration.json')))
