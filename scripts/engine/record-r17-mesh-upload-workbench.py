"""Register scoped Workbench evidence; preserve original cases and formal admission."""
import copy
import hashlib
import json
from pathlib import Path
import re
import tempfile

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

paths={k:BASE/'R17'/task/run/'result.json' for k,task,run in [
 ('workbench','mesh-upload-workbench','run-GwnCve'),
 ('panel','mesh-upload-gui-controls','run-zqP0lw'),
 ('preload','mesh-upload-gui-controls','run-jl2iBt'),
 ('components','mesh-source-document','run-rSEDqr'),
 ('meshBytes','mesh-resource-bytes','run-nCmkbk'),
 ('meshDocument','mesh-resource-document','run-cckYCa'),
 ('staticDocument','static-resource-document','run-iCCHqz'),
 ('staticBytes','static-resource-bytes','run-8OTiiA'),
 ('sourceStream','mesh-upload-source-host','run-Djp7Ou'),
 ('staticPanelLifetime','mesh-static-upload-tab-lifetime','run-i5FPnj'),
 ('spritePanel','mesh-static-upload-inherited-gui-controls','run-6iYCgu'),
 ('legacyPanel','mesh-static-upload-inherited-legacy-gui-controls','run-bDadZD')
]}
paths['checks']=BASE/'r17-mesh-upload-workbench/checks-2genm3po/result.json'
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
expected={'workbench':1,'panel':1,'preload':1,'components':26,'meshBytes':6,'meshDocument':18,'staticDocument':18,'staticBytes':6,'sourceStream':9,'staticPanelLifetime':1,'spritePanel':1,'legacyPanel':1,'checks':5,'dependencyGuard':4}
assert {k:len(d['cases']) for k,d in records.items()}==expected
for key,n in [('panel',19),('preload',1),('staticPanelLifetime',27),('spritePanel',15),('legacyPanel',34)]:
    cases=records[key]['cases'][0]['details']['cases'];assert len(cases)==n and all(c['status']=='PASS' for c in cases)

def verify_journey(row):
    assert row['status']=='PASS' and row['started']['version']=='native-player-diagnostic-session/11'
    assert 1<=row['meshReadCount']<=512 and {r['category'] for r in row['records']}=={'mesh-instance','material-data-settings'}
    for r in row['records']:assert r['bytes']==(148 if r['category']=='mesh-instance' else 16)
    assert len(row['componentLocations'])==2
    scene=read(Path(row['root'])/'scenes/main.game.json')
    objects=[o for o in scene['objects'] if o['name']==row['componentLocations'][0]['object']];assert len(objects)==1
    for loc,kind in zip(row['componentLocations'],['render:mesh3d','render:material'],strict=True):
        assert loc['object']==objects[0]['name'] and any(c['id']==loc['component'] and c['type']==kind for c in objects[0]['components'])
    assert len(row['locations'])==2
    for location in row['locations']:assert sha(Path(row['root'])/location['path'])==location['hash']
    assert row['locations'][0]['readonly'] and row['locations'][0]['image'] is None and row['locations'][0]['preview'].startswith('00000000  67 6c 54 46')
    assert row['locations'][1]['decodedPixelsMatchSource']
    for k in ['staleComponentRejected','realUnrelatedDirtyBufferPreserved','projectCloseRetired','imageBlobReleased','sourceUnchanged']:assert row[k],k
    stopped=row['stopped'];assert stopped['graceful'] and not stopped['forced'] and stopped['exitCode']==0 and stopped['closeWitness']['teardownComplete']
    assert row['reopened']['state']=='IDLE' and row['reopened']['sessionId'] is None
    assert row['afterDiagnostic']['runtime']==row['before']['runtime']
    assert row['applicationExit']=={'code':0,'signal':None}
raw_path=next(p for p in records['workbench']['artifactHashes'] if p.endswith('observations.json'))
rows=read(raw_path);assert len(rows)==1;verify_journey(rows[0])
negative=[]
for name in ['missing-component','wrong-component','forced-close','lost-draft','retained-blob']:
    r=copy.deepcopy(rows[0])
    if name=='missing-component':r['componentLocations'].pop()
    elif name=='wrong-component':r['componentLocations'][1]['component']='instance:mesh3d'
    elif name=='forced-close':r['stopped']['forced']=True
    elif name=='lost-draft':r['realUnrelatedDirtyBufferPreserved']=False
    else:r['imageBlobReleased']=False
    try:verify_journey(r)
    except AssertionError:negative.append(name)
    else:raise AssertionError(name)

prepared_path=BASE/'r17-mesh-upload-workbench/prepared-Cw20Yw/prepared.json'
prepared=read(prepared_path);assert not prepared['installed'] and not prepared['activeClientReplaced']
for field in ['sources','copied','hashes']:
    for p,h in prepared[field].items():assert sha(p)==h,(field,p);bindings[p]=h
adaptations=[]
for name in ['static-upload-tab-lifetime','static-upload-inherited-gui-controls','static-upload-inherited-legacy-gui-controls']:
    suffix='-main.mjs'
    old=ROOT/'scripts/engine'/('r17-'+name+suffix);new=ROOT/'scripts/engine'/('r17-mesh-'+name+suffix)
    assert new.read_text(encoding='utf8')==old.read_text(encoding='utf8').replace('native-player-diagnostic-session/10','native-player-diagnostic-session/11')
    adaptations.append(dict(original=ref(old),adapted=ref(new),change='Only session10 fixture/expected new-start selection to session11; all original case IDs and assertions retained. Explicit older unsupported-version checks unchanged.'))
baseline_paths=[BASE/'R17/mesh-upload-gui-controls'/r/'result.json' for r in ['run-goRq9F','run-vQ8VCQ']]+[BASE/'R17/mesh-upload-workbench/run-rK6J2V/result.json']
baselines=[]
for p in baseline_paths:
    d=read(p);assert d['status']=='FAIL' and len(d['failures'])==1 and not d.get('changedInputs')
    checked=0
    for source,frozen in d['sourceSnapshots'].items():
        if any(source.replace('\\','/').endswith(n) for n in ['PlayerDiagnosticPanel.tsx','preload.ts','R17-MESH-UPLOAD-WORKBENCH-v1.json','check-r17-mesh-upload-workbench.mjs','r17-mesh-upload-gui-controls-main.mjs']):
            assert sha(p.parent/frozen)==d['hashes'][source];checked+=1
    assert checked>=3
    baselines.append(ref(p))
race=read(BASE/'R17/mesh-source-document/run-WVV4Da/result.json')
assert race['status']=='FAIL' and len(race['failures'])==2
assert {c['id'] for c in race['cases'] if c['status']=='FAIL'}=={'actual-workbench-open-owner-after-hash','actual-workbench-open-document-after-hash'}
prior_full=BASE/'R17/mesh-upload-workbench/run-LwnXGL/result.json';frozen_full=read(prior_full)
key=next(k for k in frozen_full['sourceSnapshots'] if k.replace('\\','/').endswith('studio/electron/renderer/Workbench.tsx'))
frozen_workbench=prior_full.parent/frozen_full['sourceSnapshots'][key]
assert sha(frozen_workbench)==race['hashes']['studio/electron/renderer/Workbench.tsx']
prior_path=BASE/'r17-mesh-upload-source/source-audit-06swtjhq/audit.json';prior=read(prior_path)
for p,h in prior['protected'].items():assert sha(p)==h
docs=[ROOT/'docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json',ROOT/'docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json',ROOT/'docs/ENGINE-FRAMEWORK-WORKFLOW.md']
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentMeshUploadWorkbench' not in status
out=Path(tempfile.mkdtemp(prefix='workbench-audit-',dir=BASE/'r17-mesh-upload-workbench'))
for p in docs:(out/('before-'+p.name)).write_bytes(p.read_bytes())
limitations=[
 'Scoped manual UI/source delivery only: CPU calls and final output fields are not GPU completion, causal edits, unique shared-resource referrers or complete engine cost attribution. Controller/dynamic/internal/UI attribution remains pending.',
 'Full Workbench preserves an unrelated real Monaco draft; same-target dirty conflicts and asynchronous owner/document guards are checked through the extracted actual Workbench functions. Do not relabel controlled tests as full-app same-target dirty scenarios.',
 'Raw GLB hex and verified image preview do not qualify model decoding or Scene viewport model availability. The ordinary fixture Scene viewport reports its mesh resource unavailable while exact component navigation succeeds; this scoped work does not establish generic Scene asset preview parity.',
 'Original physical audio output deferral, R16 dependency, memory/observer overhead and numerical R16/R17/R18 qualification remain unresolved. Formal33/48 and all original48 tasks/192 cases unchanged.'
]
historical=[('run-gVa64j','Test fetch(blob) blocked by existing CSP; kept CSP intact and compared decoded image pixels to source instead; byte identity separately verified by byte/document cases.'),('run-mJytxh','Monaco DOM paint had not completed; replaced immediate marker assertion with bounded wait, same expected draft.'),('run-iDCdo0','One undo removed only newline, not the whole test edit; cleanup now restores original text through actual editor input and verifies clean state before close.')]
audit=dict(identity='r17-mesh-upload-workbench-audit/1',status='SCOPED_MESH_UPLOAD_WORKBENCH_VERIFIED',prior=ref(prior_path),contract=ref(ROOT/'docs/design/R17-MESH-UPLOAD-WORKBENCH-v1.json'),
 evidence={k:ref(p) for k,p in paths.items()},prepared=ref(prepared_path),failureBaselines=baselines,
 historicalWorkbenchFailures=[dict(evidence=ref(BASE/'R17/mesh-upload-workbench'/r/'result.json'),reason=reason) for r,reason in historical],
 postHashRaceBaseline=ref(BASE/'R17/mesh-source-document/run-WVV4Da/result.json'),postHashRaceBeforeSource=ref(frozen_workbench),
 controlledCheckerFailures=[ref(BASE/'R17/mesh-upload-gui-controls'/r/'result.json') for r in ['run-fazWTx','run-CvrT9j','run-kBmMHJ']],
 counts=dict(fullWorkbenchJourneys=1,componentLocations=2,sharedResourceLocations=2,explicitMeshReads=rows[0]['meshReadCount'],meshPanelCases=19,inheritedStaticPanelCases=27,inheritedSpritePanelCases=15,inheritedLegacyPanelCases=34,componentDocumentCases=26,meshResourceByteCases=6,meshResourceDocumentCases=18,staticResourceByteCases=6,staticResourceDocumentCases=18,streamingSourceCases=9,dependencyGuardCases=4),
 fixtureVersionAdaptations=adaptations,auditNegativeControls=negative,
 visualInspection=dict(status='INSPECTED',panel='Normal and260px at150percent; both navigation actions distinct, text wraps, table scroll stays local. Prepaint screenshots retained as superseded captures.',workbench='Actual component focus, GLB hex,4x4 normal image and unsaved marker inspected. Existing Scene viewport resource limitation explicitly retained.'),
 hashes=bindings,protected=prior['protected'],recorder=ref(Path(__file__)),limitations=limitations,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=audit['contract'],audit=ref(out/'audit.json'),remaining=limitations,qualification='NOT_RUN',formalAdmission=False)
status['currentMeshUploadWorkbench']=entry;assembly['references']['meshUploadWorkbench']=entry
note='网格上传工作台闭环已交付：会话11手动读取、148/16字节调用呈现、两个精确组件定位、共享GLB/PNG校验打开、标签快照保留与资源释放。真实工作台旅程验证变化文件拒绝、未保存脚本保留、正常关闭和项目释放；19项面板、26项组件文档、网格资源6/18项及旧静态资源6/18项、来源流9项、旧面板27/15/34项通过，类型/lint/UI合同/依赖守卫通过。此为局部功能与安全证据，数值资格、完整成本归因与Scene资源预览一致性未据此通过，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='继续控制器/动态几何、内部/UI资源成本归因及完整资格；核对普通SDK资源在Scene预览中的可用性缺口。网格来源工作台闭环已完成局部验证；R16正式依赖、第二真实音频输出暂缓、数值门槛与原始案例保持，正式33/48不变。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=docs[2].read_text(encoding='utf8').partition('\n')
docs[2].write_text(heading+newline+'\n2026-10-13 R17网格上传工作台：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentMeshUploadWorkbench')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('meshUploadWorkbench');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p) for p in docs},protected=prior['protected'],formalAdmission=False))
print(json.dumps(dict(audit=entry['audit'],status=audit['status'],counts=audit['counts'])))
