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
 ('panel','controller-material-gui-controls','run-C3Hfe7'),
 ('controllerBytes','controller-resource-bytes','run-1nD7Ix'),
 ('controllerDocument','controller-resource-document','run-2EmeG7')
]}
paths['workbench']=Path(sys.argv[1])
paths['checks']=BASE/'r17-controller-material-workbench/checks-_8b3y29i/result.json'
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
expected={'workbench':2,'panel':1,'controllerBytes':4,'controllerDocument':18,'checks':4,'dependencyGuard':4}
assert {k:len(d['cases']) for k,d in records.items()}==expected
cases=records['panel']['cases'][0]['details']['cases'];assert len(cases)==26 and all(c['status']=='PASS' for c in cases)

def verify_journey(row):
    assert row['status']=='PASS' and row['started']['version']=='native-player-diagnostic-session/13'
    assert 1<=row['controllerReadCount']<=512 and {'controller-palette','controller-weights'}<={r['category'] for r in row['records']}
    settings=[r for r in row['records'] if r['category']=='controller-material-settings']
    assert len(settings)==4 and all(r['bytes']==16 and r['instance'] is None for r in settings)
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

prepared_path=BASE/'r17-controller-material-workbench/prepared-yuDoMH/prepared.json'
prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
baseline_paths=[BASE/'R17/controller-material-gui-controls'/r/'result.json' for r in ['run-wMVC3B','run-RL0PPx']]
baselines=[]
for p in baseline_paths:
    d=read(p);assert d['status']=='FAIL' and len(d['failures'])==1 and not d.get('changedInputs')
    selected=[(source,frozen) for source,frozen in d['sourceSnapshots'].items() if any(source.replace('\\','/').endswith(n) for n in ['PlayerDiagnosticPanel.tsx','preload.ts','R17-CONTROLLER-MATERIAL-WORKBENCH-v2.json','r17-controller-material-gui-controls-main.mjs'])]
    assert len(selected)>=3
    for source,frozen in selected:assert sha(p.parent/frozen)==d['hashes'][source]
    raw=read(next(q for q in d['artifactHashes'] if q.endswith('observations.json')))
    assert 'click("controller-uploads")' in raw['error']
    started=[c for c in raw['calls'] if c['command']=='player.diagnostics.start'];assert len(started)==1
    assert started[0]['input']['version']==('native-player-diagnostic-session/12' if p.parent.name=='run-wMVC3B' else 'native-player-diagnostic-session/13')
    baselines.append(ref(p))
prior_path=BASE/'r17-player-diagnostic-commands-v13/host-audit-pm11wnt3/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentControllerMaterialUploadWorkbench' not in status
out=Path(tempfile.mkdtemp(prefix='workbench-audit-',dir=BASE/'r17-controller-material-workbench'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limitations=[
 'Session13/events2 manual CPU-upload UI only. Actual full Workbench scalar controllers establish material settings, not a textured controller window; texture mip display uses controlled panel replies derived from captured GPU test events. Raw GPU fixture context is not admitted live wire metadata.',
 'GPU-generated geometry, allocation-only buffers, copies/readback, internal/UI and other uploads remain excluded. No GPU completion, causal/unique-draw attribution or complete cost claim.',
 'Two real Workbench projects preserve unrelated Monaco drafts. Same-target dirty/owner/root/document races use18 controlled actual-callback cases; do not relabel as full-app races. Four byte-port cases cover current revalidation.',
 'JSON raw text<=64KiB and model hex<=256bytes are not decoded or schema-admitted resources. Parent model navigation does not identify embedded images/material indices.',
 'R16 dependency, deferred second physical audio output, memory/observer overhead and R16/R17/R18 numerical qualification remain unresolved. Formal33/48 and original48tasks/192cases unchanged.'
]
audit=dict(identity='r17-controller-material-workbench-audit/1',status='SCOPED_CONTROLLER_MATERIAL_WORKBENCH_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-CONTROLLER-MATERIAL-WORKBENCH-v2.json'),
 evidence={k:ref(p) for k,p in paths.items()},prepared=ref(prepared_path),failureBaselines=baselines,
 failureExplanation='Original session12 start rejected by explicit13 actor. First implementation starts13 but compact button gate still accepts12 only; retained failing input snapshots and fixed controllerFormat-based gate without weakening assertions.',
 counts=dict(fullWorkbenchJourneys=2,materialSettingsCalls=8,materialSettingsCpuBytes=128,resourceLocations=8,changedResourcesRejected=8,normalDiagnosticCloses=2,projectCloseRetirements=2,explicitControllerReads=sum(r['controllerReadCount'] for r in rows),panelCases=26,malformedReceiptControls=18,controllerResourceByteCases=4,controllerResourceDocumentCases=18,dependencyGuardCases=4),
 auditNegativeControls=negative,
 visualInspection=dict(status='INSPECTED',panel='gui-j8EW3v: normal,260px150percent controls and records screenshots individually inspected; wrapped content and no horizontal overflow. Material mip text asserted in controlled DOM; no dedicated texture screenshot inspected.',workbench='run-vMdFfS/controller-0: resource-mesh, resource-controller, unsaved-buffer-preserved and actual-controller-upload-events screenshots individually inspected. Other screenshots and second project verified by assertions only.'),
 hashes=bindings,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limitations,qualification='NOT_RUN',formalAdmission=False)

assert audit['visualInspection']['workbench']!='VISUAL_PENDING','Inspect real Workbench screenshots before registration.'
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentControllerMaterialUploadWorkbench']=entry;assembly['references']['controllerMaterialUploadWorkbench']=entry
note='控制器材质工作台接入会话13/events2：九类CPU调用及纹理尺寸/mip/色彩空间显示，保留会话12/events1，错版回复和缓存拒绝。两个完整普通SDK9标量控制器项目验证8次真实材质设置写入/128字节、8次资源定位及变化拒绝、草稿保护、正常关闭与项目清理。26项面板、4组字节、18组实际文档回调及四项守卫通过。纹理展示为受控面板证据，普通窗口纹理链路、内部/UI成本和数值资格仍待完成，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='继续普通控制器窗口纹理链路的可用来源归因、内部/UI及其他未覆盖成本与完整数值资格。材质设置的原生、宿主/MCP、来源和Workbench已局部验证；R16正式依赖、第二真实音频暂缓及原始案例保留，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17控制器材质工作台：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentControllerMaterialUploadWorkbench')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('controllerMaterialUploadWorkbench');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],status=audit['status'],counts=audit['counts'])))
