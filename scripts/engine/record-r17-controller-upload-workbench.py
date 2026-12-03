"""Register scoped Workbench evidence; preserve original cases and formal admission."""
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile
import sys

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
def read(p): return json.loads(Path(p).read_text(encoding='utf8'))
HASH_CACHE={}
def sha(p):
    p=Path(p).resolve();st=p.stat();key=(str(p),st.st_size,st.st_mtime_ns)
    if key not in HASH_CACHE:
        with p.open('rb') as f:HASH_CACHE[key]=hashlib.file_digest(f,'sha256').hexdigest()
    return HASH_CACHE[key]
def ref(p):
    p=Path(p).resolve();return dict(path=p.relative_to(ROOT).as_posix(),sha256=sha(p))
def write(p,v): Path(p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')

assert len(sys.argv)==2,'full workbench result path'
paths={k:BASE/'R17'/task/run/'result.json' for k,task,run in [
 ('panel','controller-upload-gui-controls','run-s7LMY4'),
 ('preload','controller-upload-gui-controls','run-6pS6el'),
 ('controllerBytes','controller-resource-bytes','run-PhWdhR'),
 ('controllerDocument','controller-resource-document','run-JfnJze'),
 ('meshDocument','mesh-resource-document','run-mx9Zfm'),
 ('staticDocument','static-resource-document','run-m3hQld'),
 ('meshBytes','mesh-resource-bytes','run-RUIs6A'),
 ('staticBytes','static-resource-bytes','run-5n2h2B'),
 ('sourceStream','controller-upload-source-host','run-qYtlrT')
]}
paths['workbench']=Path(sys.argv[1])
paths['checks']=BASE/'r17-controller-upload-workbench/checks-wkexxxfg/result.json'
checks=read(paths['checks']);guard_log=Path(next(c['log'] for c in checks['cases'] if c['id']=='actual-dependency-guard'))
paths['dependencyGuard']=Path(re.search(r'PASS P68-01: 4/4 actual cases; (.+)',guard_log.read_text(encoding='utf8')).group(1).strip())/'result.json'
records,bindings={},{}
for key,path in paths.items():
    d=read(path);assert d['status']=='PASS' and not d.get('failures') and not d.get('skips') and not d.get('changedInputs'),key
    assert d['cases'] and all(c['status']=='PASS' for c in d['cases']),key
    for field in ['hashes','artifactHashes']:
        for p,h in d.get(field,{}).items():assert sha(p)==h,(key,p);bindings[p]=h
    records[key]=d;bindings[str(path)]=sha(path)
    print(json.dumps(dict(verified=key,cases=len(d['cases']))),flush=True)
expected={'workbench':2,'panel':1,'preload':1,'controllerBytes':4,'controllerDocument':18,'meshBytes':6,'meshDocument':18,'staticDocument':18,'staticBytes':6,'sourceStream':9,'checks':4,'dependencyGuard':4}
assert {k:len(d['cases']) for k,d in records.items()}==expected
for key,n in [('panel',21),('preload',1)]:
    cases=records[key]['cases'][0]['details']['cases'];assert len(cases)==n and all(c['status']=='PASS' for c in cases)

def verify_journey(row):
    assert row['status']=='PASS' and row['started']['version']=='native-player-diagnostic-session/12'
    assert 1<=row['controllerReadCount']<=512 and {'controller-palette','controller-weights'}<={r['category'] for r in row['records']}
    for r in row['records']:
        if r['category'] in ['controller-palette','controller-weights']:
            assert r['bytes']==(1024 if r['category']=='controller-palette' else 16) and r['instance'].startswith('animation-instance:')
    assert [r['role'] for r in row['locations']]==['controller','base','animation','mesh']
    for loc in row['locations']:
        p=Path(row['root'])/loc['path'];raw=p.read_bytes()
        assert sha(p)==loc['hash'] and loc['readonly'] and loc['changedFileRejected']
        if loc['role']=='mesh':
            expected='\n'.join(f'{offset:08x}  '+' '.join(f'{b:02x}' for b in raw[offset:min(offset+16,256)]) for offset in range(0,min(len(raw),256),16))
            assert loc['preview']==expected and '未解码模型' in loc['text']
        else:
            import codecs
            decoder=codecs.getincrementaldecoder('utf-8')();preview=decoder.decode(raw[:65536],final=len(raw)<=65536)
            assert loc['preview']==preview and 'JSON 原始文本' in loc['text'] and '未进行内容结构校验' in loc['text']
    for k in ['realUnrelatedDirtyBufferPreserved','testDraftDiscardedWithoutSave','projectCloseRetired','sourceUnchanged']:assert row[k],k
    stopped=row['stopped'];assert stopped['graceful'] and not stopped['forced'] and stopped['exitCode']==0 and stopped['closeWitness']['teardownComplete']
    assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
    assert row['afterDiagnostic']['runtime']==row['before']['runtime']
    assert row['applicationExit']=={'code':0,'signal':None}
raw_path=next(p for p in records['workbench']['artifactHashes'] if p.endswith('observations.json'))
rows=read(raw_path);assert len(rows)==2
for row in rows:verify_journey(row)
negative=[]
for name in ['missing-resource','wrong-bytes','forced-close','lost-draft','retained-player']:
    r=copy.deepcopy(rows[0])
    if name=='missing-resource':r['locations'].pop()
    elif name=='wrong-bytes':r['locations'][0]['preview']+='wrong'
    elif name=='forced-close':r['stopped']['forced']=True
    elif name=='lost-draft':r['realUnrelatedDirtyBufferPreserved']=False
    else:r['projectCloseRetired']=False
    try:verify_journey(r)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)

prepared_path=BASE/'r17-controller-upload-workbench/prepared-UESheA/prepared.json'
prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
baseline_paths=[BASE/'R17/controller-upload-gui-controls'/r/'result.json' for r in ['run-yznHpa','run-WC2RQ0','run-XwfWqb']]
baselines=[]
for p in baseline_paths:
    d=read(p);assert d['status']=='FAIL' and len(d['failures'])==1 and not d.get('changedInputs')
    selected=[(source,frozen) for source,frozen in d['sourceSnapshots'].items() if any(source.replace('\\','/').endswith(n) for n in ['PlayerDiagnosticPanel.tsx','preload.ts','R17-CONTROLLER-UPLOAD-WORKBENCH-v1.json','r17-controller-upload-gui-controls-main.mjs'])]
    assert len(selected)>=3
    for source,frozen in selected:assert sha(p.parent/frozen)==d['hashes'][source]
    raw=read(next(q for q in d['artifactHashes'] if q.endswith('observations.json')))
    assert any(t in raw['error'] for t in ['Missing explicit manual controller upload action','Missing actual preload controller resource byte port','Controller context must not overflow'])
    baselines.append(ref(p))
prior_path=BASE/'r17-controller-upload-source/source-audit-l_5dphyl/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentControllerUploadWorkbench' not in status
out=Path(tempfile.mkdtemp(prefix='workbench-audit-',dir=BASE/'r17-controller-upload-workbench'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limitations=[
 'Manual CPU-upload UI/resource delivery only. GPU-generated geometry, controller material/internal/UI and other uploads remain excluded; no causal/unique-draw or complete cost claim.',
 'Actual full Workbench tests preserve an unrelated Monaco draft. Same-target dirty-before/during/after, owner/root/document generations, changed byte/mapping receipts and image replacement disposal are controlled tests of the actual callbacks; do not relabel them as full-app races.',
 'JSON raw text<=64KiB and model raw hex<=256bytes do not establish JSON schema, controller/skin membership or decoded geometry. Current catalog mapping is revalidated but is not authenticated captured-event metadata.',
 'R16 dependency, second physical audio output deferral, memory/observer overhead and numerical R16/R17/R18 qualification remain unresolved. Formal33/48 and original48tasks/192cases unchanged.'
]
audit=dict(identity='r17-controller-upload-workbench-audit/1',status='SCOPED_CONTROLLER_UPLOAD_WORKBENCH_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-CONTROLLER-UPLOAD-WORKBENCH-v1.json'),
 evidence={k:ref(p) for k,p in paths.items()},prepared=ref(prepared_path),failureBaselines=baselines,
 historicalWorkbenchFailures=[dict(evidence=ref(BASE/'R17/controller-upload-workbench/run-5P6S36/result.json'),reason='First return-to-tab read preceded async status restore; capture already showed retained rows. Added bounded wait preserving expected count. Draft restoration via Input.insertText triggered Monaco indentation; cleanup uses actual discard confirmation and reopens unchanged file. Navigation draft and disk-hash assertions retained.')],
 controlledCheckerFailures=[ref(BASE/'R17/controller-upload-gui-controls/run-jEbFqJ/result.json')],
 counts=dict(fullWorkbenchJourneys=2,resourceLocations=8,changedResourcesRejected=8,normalDiagnosticCloses=2,projectCloseRetirements=2,explicitControllerReads=sum(r['controllerReadCount'] for r in rows),panelCases=21,malformedReceiptControls=18,controllerResourceByteCases=4,controllerResourceDocumentCases=18,inheritedResourceByteCases=12,inheritedResourceDocumentCases=36,streamingSourceCases=9,dependencyGuardCases=4),
 auditNegativeControls=negative,
 visualInspection=dict(status='INSPECTED',panel='Normal and260px150percent inspected; long metadata wrap fix confirmed and horizontal overflow assertion passes.',workbench='Individually inspected controller-0 resource-controller, resource-base, resource-mesh, unsaved-buffer-preserved and actual-controller-upload-events screenshots from run-eM9wmr. Read-only raw text/hex, truncation labels, source paths and hashes, retained dirty-script marker, and the 205-call/471696-byte CPU table are visible with no overlapping content. Animation preview and both journey outcomes are checked by assertions; no claim that every screenshot was visually inspected.'),
 hashes=bindings,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limitations,qualification='NOT_RUN',formalAdmission=False)
assert audit['visualInspection']['workbench']!='VISUAL_PENDING','Inspect real Workbench screenshots before registration.'
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentControllerUploadWorkbench']=entry;assembly['references']['controllerUploadWorkbench']=entry
note='控制器上传工作台闭环已交付：会话12手动读取七类CPU调用，按回执和实际字节双重校验打开控制器、基准、动画与模型依赖。两个真实普通SDK9项目验证8次资源打开/变化拒绝、未保存脚本保留、正常关闭与项目清理；21项面板（含18异常回执）、4组字节、18组实际文档回调、旧资源12/36组、来源流9组通过。260px150%元数据溢出已复现修复并检查截图，类型/lint/UI合同/真实依赖守卫通过。数值资格和完整成本归因仍未完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='继续控制器材质、内部/UI及其他未覆盖资源成本归因与完整数值资格。控制器CPU上传的宿主、MCP、来源和工作台闭环已局部验证；R16正式依赖、第二真实音频暂缓与原始案例保留，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17控制器上传工作台：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerUploadWorkbench')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerUploadWorkbench');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],status=audit['status'],counts=audit['counts'])))
