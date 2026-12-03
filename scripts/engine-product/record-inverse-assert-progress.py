"""Bind current matrix attribution and the complete ordinary inverse-assert trial."""
import datetime
import hashlib
import json
import pathlib
import shutil
import sys
import tempfile

root=pathlib.Path.cwd();base=root/'artifacts/engine-product/N08';hashes={};cache={};aliases=[]
def read(p):return json.loads(pathlib.Path(p).read_text(encoding='utf-8-sig'))
def sha(p):
    p=pathlib.Path(p).resolve()
    if p not in cache:
        with p.open('rb') as f:cache[p]=hashlib.file_digest(f,'sha256').hexdigest()
    return cache[p]
spec=read(root/'docs/development/contracts/N08-INVERSE-ASSERT.json')
local_folder=base/'inverse-assert-check-WTyHUg';local=read(local_folder/'analysis.json')
versions={pathlib.Path(r['path']).resolve():{r['sha256']:pathlib.Path(r['snapshot'])} for r in spec['sources']}
for row,key,hkey in zip(spec['sources'],['candidate','paletteCandidate'],['candidateSha256','paletteCandidateSha256']):versions[pathlib.Path(row['path']).resolve()][local[hkey]]=pathlib.Path(local[key])
builder=root/'scripts/engine-product/prepare-matrix-admission-parts.mjs';old_builder=base/'matrix-admission-part-before-finally-fix.mjs'
versions[builder]={sha(old_builder):old_builder}
def bind(p,expected=None):
    p=pathlib.Path(p).resolve();actual=sha(p)
    if expected is not None and actual!=expected:
        saved=versions.get(p,{}).get(expected);assert saved and sha(saved)==expected,(str(p),expected,actual)
        row=dict(originalPath=str(p),expectedSha256=expected,snapshot=str(saved))
        if row not in aliases:aliases.append(row)
        hashes[str(saved)]=expected
    hashes[str(p)]=actual;return p
def bound(p):
    p=bind(p);d=read(p)
    for key in ('hashes','sourceHashes','artifactHashes','projectHashes'):
        for name,h in d.get(key,{}).items():bind(name,h)
    return d
def gate(p,count=1,passed=True):
    d=bound(p);assert d['status']==('PASS' if passed else 'FAIL') and len(d['cases'])==count
    assert not d['skips'] and not d['changedInputs'];assert len(d['failures'])==(0 if passed else 1)
    assert all(c['status']==('PASS' if passed else 'FAIL') for c in d['cases']);return d

folder=base/'studio-engine-profile-prepared-MsWhCR/capture-D9DGzC';analysis=bound(folder/'matrix-admission-part-analysis.json');raw=bound(folder/'result.json')
gate(root/'artifacts/engine-functional/N08/matrix-admission-parts/run-n9X3mX/result.json')
assert raw['status']=='PASS' and raw['progress']['frames']==4200 and raw['retirement']==dict(checked=13,alive=[])
assert len(analysis['negativeControls'])==11 and len(analysis['originalPhaseControls'])==8 and len(analysis['originalClockControls'])==12
assert analysis['rows']==126 and analysis['palettePreparedRows']==125 and analysis['retainedPictureRows']==2
failed_folder=base/'studio-engine-profile-prepared-2WJq82/capture-tSjRo7'
failure=bound(failed_folder/'result.json');gate(root/'artifacts/engine-functional/N08/matrix-admission-parts/run-a1vW3E/result.json',passed=False)
assert failure['status']=='FAIL' and 'ENGINE_PROFILE_COLD_RENDER_NOT_READY' in failure['error']
assert any('MATRIX_PROBE_ALREADY_ACTIVE' in r['status'] for r in failure['coldReadiness'])
retirement=bound(failed_folder/'failed-retirement.json');assert retirement['status']=='PASS' and retirement['alive']==[] and retirement['cleanupExit']['code']==0
bind(failed_folder/'retirement-query-self-match.json')
local=bound(local_folder/'analysis.json');gate(root/'artifacts/engine-functional/N08/inverse-assert/run-rKbjBS/result.json')
assert local['candidateDecision']=='ELIGIBLE_FOR_ORDINARY_TRIAL' and local['reduction']>=.10
assert local['verify']==dict(matrices=2192,rejections=96,accessCases=2,palettes=1280,invalidPoses=7,inverseCases=5296,inverseRejects=95,customCases=4,assertionReadCases=32,heldFrame=True,detachedOutput=True)
project=gate(root/'artifacts/engine-functional/R15/controller-project-admission/run-mSilBi/result.json',6)
palette=gate(root/'artifacts/engine-functional/R15/controller-palette/run-enQVnc/result.json',3)
admission=gate(root/'artifacts/engine-functional/N08/palette-admission/run-4JANUK/result.json',5)
picture=gate(root/'artifacts/engine-functional/N08/render-worker-picture-window/run-Znedic/result.json',2)
pixels=picture['cases'][0]['details'];assert pixels['actualPngEqual'] and pixels['pointerEqual'] and pixels['devicePngEqual'] and pixels['ownedAfterClose']==0
assert pixels['asyncProbe']['fences']==pixels['asyncProbe']['deleted']==23 and not pixels['asyncProbe']['errors']
control_folder=base/'input-capture-page-prepared-8MkMjF/capture-1RrYtJ'
control=bound(control_folder/'input-latency-analysis.json');control_raw=bound(control_folder/'result.json')
gate(root/'artifacts/engine-functional/N08/input-diagnostics-off/run-ubtQn6/result.json')
assert len(control['negativeControls'])==5 and control_raw['retirement']==dict(checked=13,alive=[]) and control['upperBoundMs']['samples']==120
candidates=[]
assert len(sys.argv)==3
for arg in sys.argv[1:]:
    p=pathlib.Path(arg).resolve();a=bound(p/'input-latency-analysis.json');r=bound(p/'result.json');bound(p.parent/'prepared.json')
    assert len(a['negativeControls'])==5 and r['retirement']==dict(checked=13,alive=[]) and a['upperBoundMs']['samples']==120
    matches=[]
    for g in (root/'artifacts/engine-functional/N08/input-diagnostics-off').glob('*/result.json'):
        if str(p/'result.json') in read(g).get('artifactHashes',{}):matches.append(g)
    assert len(matches)==1;gate(matches[0]);candidates.append(dict(raw=str(p/'result.json'),gate=str(matches[0]),p95Ms=a['upperBoundMs']['p95'],controls=5,retirement=r['retirement']))
retained=all(c['p95Ms']<=100 and c['p95Ms']<=control['upperBoundMs']['p95']+5 for c in candidates)
for row,key,hkey in zip(spec['sources'],['candidate','paletteCandidate'],['candidateSha256','paletteCandidateSha256']):
    assert sha(row['path'])==(local[hkey] if retained else row['sha256']);bind(row['path']);bind(row['snapshot']);bind(local[key],local[hkey])
if not retained:bound(base/'inverse-assert-restoration.json')
for name in ('N08-MATRIX-ADMISSION-PARTS.json','N08-INVERSE-ASSERT.json'):bound(root/'docs/development/contracts'/name)
for name in ('prepare-matrix-admission-parts.mjs','capture-matrix-admission-parts.mjs','analyze-matrix-admission-parts.py','check-inverse-assert.mjs','check-inverse-assert-original.mjs'):bind(root/'scripts/engine-product'/name)
for pattern in ('matrix-admission-part-*.log','inverse-assert-*.log'):
    for p in base.glob(pattern):
        if p.name!='inverse-assert-progress-record.log':bind(p)
for name in ('inverse-assert-types.log','inverse-assert-lint.log','matrix-admission-part-lint.log'):assert not (base/name).read_text(encoding='utf8').strip()
bind(base/'inverse-assert-recorder-before-encoding-fix.py');bind(old_builder);bind(__file__)
invariants=read(root/'docs/development/contracts/N08-MATRIX-ADMISSION-PARTS.json')['sourceHashes']
invariants={p:h for p,h in invariants.items() if pathlib.Path(p).resolve() not in [pathlib.Path(r['path']).resolve() for r in spec['sources']]}
for p,h in invariants.items():bind(p,h)
record=dict(identity='n08-inverse-assert-progress/1',status='INVERSE_ASSERT_RETAINED_AFTER_LOCAL_AND_ORDINARY_CHECKS' if retained else 'INVERSE_ASSERT_REJECTED_ORDINARY_CRITERIA_AND_EXACTLY_RESTORED',
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),qualification='NOT_RUN',analysis=str(folder/'matrix-admission-part-analysis.json'),
    rows=analysis['rows'],paletteMatrix=analysis['paletteMatrix'],numericMatrix=analysis['numericMatrix'],numericWork=analysis['numericWork'],
    diagnosticControls=dict(nested=11,originalPhases=8,originalClock=12),failedDiagnostic=dict(raw=str(failed_folder/'result.json'),retirement=retirement),
    localTrial=local,retained=retained,productionSources=[dict(path=r['path'],sha256=sha(r['path'])) for r in spec['sources']],
    originalChecks=dict(projectCases=6,paletteCases=3,paletteAdmissionCases=5,pictureCases=2,picture=pixels),
    ordinaryControlP95Ms=control['upperBoundMs']['p95'],ordinaryCandidates=candidates,unchangedPresentationSources=invariants,sourceAliases=aliases,
    failuresPreserved=['Initial recorder stopped on an unsupported UTF8 BOM codec alias before writing evidence; corrected to utf-8-sig. Original failure/script retained; active recorder stdout excluded until it is terminal.',
        'First isolated diagnostic failed cold retry because probe ownership survived an exception. Current build starts only with diagnostics enabled and uses finally; original failure and snapshot retained.',
        'Initial failed-process retirement query matched its own PowerShell command line. Original query result preserved; corrected query excludes only its ownPID and finds no root/build processes.'],
    limitations=['Nested diagnostic wall times include observer/GC/preemption and are not native instruction self-time. No repeated identity hit occurred in the measured shape checks; no extra shape cache added.',
        '35.27percent local preparation improvement is not an end-to-end speedup. Ordinary input includes composed PNG capture/decode; no physical scanout or stable fullN08qualification.',
        'Original pixel/input/idle/device tests pass, and presenter/RAF/context settings are unchanged. Static screenshot inspection does not prove absence of all temporal flicker.',
        'AllN08-02acceptance remain NOT_RUN; audio listening and administrator heap sampling deferrals persist.'],hashes=hashes)
out=pathlib.Path(tempfile.mkdtemp(prefix='inverse-assert-progress-',dir=base));result=out/'result.json';result.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance']) and not any('inverse-assert-progress-' in p for p in task['evidence'])
shutil.copyfile(plan_path,out/'ENGINE-PLAN.before.json');task['evidence'].append(result.relative_to(root).as_posix())
summary='完整4200回调细分矩阵准入：126普通尾行中有限性/复制均值0.3167ms、求逆0.5786ms；模型矩阵resolve0.6421ms，结构证明0.2008ms、实际准备0.2651ms，每帧128查询/平均111.11准备、重复结构身份0，未增加无命中缓存。原11新增/8阶段/12时钟负控、13进程回收通过；首次诊断冷重试计时器未清理失败已修复并保留。专用只验证逆矩阵函数省去无人消费的输出存储，原invert不变；5296逆矩阵/95拒绝、32读取顺序、1280palette及原编译6/palette3/准入5/GameScene2项通过，23栅栏与设备回收、像素/输入/空闲恢复通过。完整prepare局部中位1.205→0.780ms减少35.27%。'
summary+=f'普通对照P95={control["upperBoundMs"]["p95"]:.4f}ms，候选'+ '/'.join(f"{c['p95Ms']:.4f}" for c in candidates)+'ms；'+('符合预定两轮100ms及相邻对照+5ms标准，保留仅palette热路径专用校验。' if retained else '未满足预定普通标准，候选归档并精确恢复两文件。')
summary+='未把局部收益等同输入改善；固定UI、保留缓冲、同步呈现、RAF-only及0/4ms均未改，验收仍NOT_RUN。'
task['implementation']['completed'].append(summary)
task['implementation']['remaining'][0]=('保留通过局部和普通门槛的palette专用逆矩阵断言，继续按实际墙钟分段减少重复矩阵准入/准备；' if retained else '专用逆矩阵断言虽局部改善35.27%但普通门槛未过，保持恢复版本并检查剩余提交/合成等待；')+'结构证明没有同帧重复身份命中，不能添加无收益缓存。保持防闪烁呈现与原数值/错误边界；普通输入非物理扫描输出且完整N08稳定档位/帧/内存资格、听音和管理员堆采样仍待完成。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(result),bindings=len(hashes),aliases=len(aliases),retained=retained,controlP95=control['upperBoundMs']['p95'],candidateP95=[c['p95Ms'] for c in candidates])))
