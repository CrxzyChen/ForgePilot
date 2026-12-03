"""Register controlled panel evidence, never imply actual asset-opening delivery."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile

ROOT=Path(__file__).resolve().parents[2]
BASE=ROOT/'artifacts/engine-functional'
def read(p):return json.loads((ROOT/p).read_text(encoding='utf8'))
def sha(p):
    with (ROOT/p).open('rb')as f:return hashlib.file_digest(f,'sha256').hexdigest()
def ref(p):return {'path':str(p).replace('\\','/'),'sha256':sha(p)}
def write(p,v):(ROOT/p).write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
bindings={}
def bind(p,h=None):
    actual=sha(p);assert h is None or h==actual,(str(p),h,actual);bindings[str(p)]=actual
paths={
    'static':BASE/'R17/static-upload-gui-controls/run-X17CQ4/result.json',
    'sprite':BASE/'R17/static-upload-inherited-gui-controls/run-5PYTh2/result.json',
    'legacy':BASE/'R17/static-upload-inherited-legacy-gui-controls/run-XUdoN5/result.json',
}
data={};inner={}
for key,count in zip(paths,[19,15,34],strict=True):
    p=paths[key];d=read(p);data[key]=d;bind(p)
    assert d['status']=='PASS' and len(d['cases'])==1 and d['cases'][0]['status']=='PASS'
    assert not d['failures'] and not d['skips'] and not d['changedInputs']
    for field in ['hashes','artifactHashes']:
        for source,h in d[field].items():bind(Path(source),h)
    raw=read(next(Path(a)for a in d['artifactHashes']if a.endswith('observations.json')));inner[key]=raw
    assert raw['status']=='PASS' and len(raw['cases'])==count and len({c['id']for c in raw['cases']})==count
    assert all(c['status']=='PASS'for c in raw['cases'])
static_cases={c['id']:c for c in inner['static']['cases']}
assert static_cases['malformed-resource-receipts-never-navigate']['controls']==4
assert 'missing-admitted-opener-disables-navigation' in static_cases
visual=static_cases['keyboard-focus-and260px150percent']
assert visual['geometry']['scroll']<=visual['geometry']['client']+1
assert visual['focused']['visible'] and visual['focused']['hasFocus'] and visual['focused']['outline']!='none'
assert visual['focused']['accent']=='#49cddd'
assert all(c['input']['version']=='native-player-diagnostic-session/10'for c in inner['static']['calls']if c['command'].endswith('.start'))
assert any(c['command']=='player.diagnostics.static-uploads'for c in inner['static']['calls'])
assert any(c['command']=='player.diagnostics.static-source'for c in inner['static']['calls'])

# Preserve inherited assertion bodies. Only their explicit default-start
# selection changes; unused destructured legacy fields have harmless aliases.
for kind in ['', 'legacy-']:
    old=Path('scripts/engine/r17-upload-'+kind+'gui-controls-main.mjs')
    new=Path('scripts/engine/r17-static-upload-inherited-'+kind+'gui-controls-main.mjs')
    original=(ROOT/old).read_text(encoding='utf8')
    revised=(ROOT/new).read_text(encoding='utf8')
    for name in ['frameTargets','frameTargetPayloadBytes','observedResourceAndTargetPayloadBytes','frameTargetScope','spriteWork']:
        revised=revised.replace(name+':_'+name,name)
    revised=revised.replace("assert.equal(input.version,'native-player-diagnostic-session/10')","assert.equal(input.version,'native-player-diagnostic-session/9')")
    assert revised==original
    bind(old);bind(new)

failures=[]
for run,reason in [
    ('run-ANwHRo','Before production UI edits, harness accidentally queried the sprite button then rejected the old default session9. This proves the default selection mismatch, not the missing static action.'),
    ('run-60xDn0','New panel passed11 controls; copied version-gating selector still pointed to the sprite action. Probe-only correction preserves actual session9 sprite support.'),
    ('run-wkG1gk','Baseline replay failed to build because esbuild Go regex filters reject the JavaScript u flag; no UI case executed.'),
    ('run-LapbVs','18 cases passed; new missing-opener case clicked before the new project mount completed. Added mount readiness wait, no production change.'),
    ('run-jey7xb','After correcting the probe, replayed the immutable pre-edit panel source in real Electron: missing static upload action, zero cases passed. This is explicitly an after-edit replay of frozen before-edit code.'),
]:
    p=BASE/'R17/static-upload-gui-controls'/run/'result.json';d=read(p);bind(p)
    assert d['status']=='FAIL' and len(d['failures'])==1
    for a,h in d['artifactHashes'].items():bind(Path(a),h)
    failures.append({**ref(p),'reason':reason})
first_path=BASE/'R17/static-upload-gui-controls/run-ANwHRo/result.json';first=read(first_path)
panel_key=next(p for p in first['sourceSnapshots']if p.replace('\\','/').endswith('studio/electron/renderer/PlayerDiagnosticPanel.tsx'))
panel_snapshot=first_path.parent/first['sourceSnapshots'][panel_key];bind(panel_snapshot,first['hashes'][panel_key])
replay=read(BASE/'R17/static-upload-gui-controls/run-jey7xb/result.json')
raw=read(next(Path(a)for a in replay['artifactHashes']if a.endswith('observations.json')))
config=read(next(Path(a)for a in replay['artifactHashes']if a.endswith('config.json')))
assert Path(config['baselinePanel'])==panel_snapshot and not raw['cases']
assert 'Missing explicit manual upload action' in raw['error']
assert "data-action=\"static-uploads\"" not in panel_snapshot.read_text(encoding='utf8')

prior_path=BASE/'r17-static-upload-source/source-audit-5p9rszb5/audit.json';prior=read(prior_path);bind(prior_path)
for p,h in prior['protected'].items():bind(Path(p),h)
contract=Path('docs/design/R17-STATIC-UPLOAD-WORKBENCH-v1.json');bind(contract);bind(Path(__file__))
docs=[Path('docs/testing/R17-INDEPENDENT-CONSTRUCTION-STATUS.json'),Path('docs/testing/R17-ORIGINAL-CASE-ASSEMBLY-v2.json'),Path('docs/ENGINE-FRAMEWORK-WORKFLOW.md')]
status,assembly=map(read,docs[:2]);before_status,before_assembly=copy.deepcopy(status),copy.deepcopy(assembly)
assert 'currentStaticUploadPanel' not in status
out=Path(tempfile.mkdtemp(prefix='panel-audit-',dir=BASE/'r17-static-upload-workbench'))
for p in docs:(out/('before-'+p.name)).write_bytes((ROOT/p).read_bytes())
limits=[
    'Controlled Electron panel/callback evidence only. Workbench has no admitted static resource-opening callback yet; locate actions remain disabled there. No claim of actual opened/displayed resource bytes or full-window native upload journey.',
    'Actual64MiB resource byte-delivery IPC, raw returned-byte hash verification, dirty/document/project ownership guards before activation, bounded image/OBJ/GLB display and two full Workbench project journeys remain NOT_IMPLEMENTED/NOT_RUN.',
    'Old ordinary8MiB assetPreview and sprite scene-source navigation are not substituted for static resource opening. Missing scene provenance does not erase independent resource identity; missing resource identity disables that event.',
    'Other upload categories and numeric observer/memory/GPU/full qualification remain pending. R16 formal dependency/R18 not released; second physical audio device remains deferred.'
]
checks=[
    dict(command='node node_modules/typescript/bin/tsc --noEmit',exitCode=0,evidenceKind='EXEC_TOOL_TRANSCRIPT',scope='After production panel/component edits; no later production changes.'),
    dict(command='node node_modules/oxlint/bin/oxlint (two production files and six new harness/runner files)',exitCode=0,evidenceKind='EXEC_TOOL_TRANSCRIPT',scope='Full targeted lint passed; final main-harness mount-wait edit then separately linted successfully.'),
    dict(command='npm run check:studio-ui-contract',exitCode=0,evidenceKind='EXEC_TOOL_TRANSCRIPT',scope='14 canonical tokens,11 surfaces and Copilot activity checks passed.')
]
audit=dict(identity='r17-static-upload-panel-audit/1',status='SCOPED_STATIC_UPLOAD_PANEL_CONTROLS_VERIFIED_OPENING_PENDING',contract=ref(contract),prior=ref(prior_path),evidence={k:ref(p)for k,p in paths.items()},counts=dict(staticControls=19,inheritedSpriteControls=15,inheritedLegacyControls=34,fullWorkbenchJourneys=0),
           frozenPanel=ref(panel_snapshot),retainedFailures=failures,checks=checks,visualInspection='Normal and260px150percent screenshots inspected from run-TOCfma; identical production panel/component/styles to final run-X17CQ4. Current screenshots and focus/geometry additionally bound by final artifacts.',hashes=bindings,protected=prior['protected'],limitations=limits,qualification='NOT_RUN',formalAdmission=False)
write(out/'audit.json',audit)
entry=dict(status=audit['status'],contract=ref(contract),audit=ref(out/'audit.json'),implementation='MANUAL_STATIC_PANEL_AND_CONTROLLED_VERIFICATION_CALLBACK',remaining=limits,qualification='NOT_RUN',formalAdmission=False)
status['currentStaticUploadPanel']=entry;assembly['references']['staticUploadPanel']=entry
note='静态上传面板已按新窗口session/10接入手动读取、四类资源/纹理mip/调用字节及失败延后/截断/缺失显示。受控Electron19项、继承精灵15项和既有诊断34项通过，保留原断言（仅默认启动版本改10）；键盘焦点、260px/150%与UI合同检查通过。初始探针误用精灵按钮及旧版门控选择器，均保留失败；修正后以冻结的修改前面板源码重放，确认缺失静态按钮。当前工作台资源打开回调尚未实现，定位保持禁用；受控回调不是实际资源打开验收，正式33/48不变。'
assembly['remainingWork']['system-resource-cost-attribution']+=' '+note
for case in assembly['cases']:
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:case['reconciliation']+=' '+note
status['next']='实现静态资源实际字节读取与工作台只读打开：先冻结IPC/打开路径失败基线，覆盖64MiB限制、当前文件/返回字节哈希、脏缓冲和项目/文档归属，再连接现有面板定位回调并完成两个真实Workbench旅程。保留R16/R18、其他上传类别和性能资格遗留，第二真实音频设备暂缓。'
write(docs[1],assembly);status['currentOriginalCaseAssembly']['sha256']=sha(docs[1]);write(docs[0],status)
heading,newline,rest=(ROOT/docs[2]).read_text(encoding='utf8').partition('\n')
(ROOT/docs[2]).write_text(heading+newline+'\n2026-10-13 R17静态上传面板：'+note+' 见[独立审核](../'+(out/'audit.json').relative_to(ROOT).as_posix()+')。\n'+rest,encoding='utf8',newline='\n')
actual,mapped=map(read,docs[:2]);actual.pop('currentStaticUploadPanel')
for key in ['next','currentOriginalCaseAssembly']:actual[key]=before_status[key]
assert actual==before_status
mapped['references'].pop('staticUploadPanel');mapped['remainingWork']=before_assembly['remainingWork']
for case,old in zip(mapped['cases'],before_assembly['cases'],strict=True):
    if case['id'] in ['P88-02-C1','P88-02-C3','P88-02-C4']:
        assert case['reconciliation']==old['reconciliation']+' '+note;case['reconciliation']=old['reconciliation']
assert mapped==before_assembly
for p,h in prior['protected'].items():assert sha(p)==h
write(out/'registration.json',dict(audit=entry['audit'],docs={str(p):sha(p)for p in docs},protected=prior['protected'],qualification='NOT_RUN',formalAdmission=False))
print(json.dumps({'audit':entry['audit'],'status':entry['status'],'counts':audit['counts']}))
