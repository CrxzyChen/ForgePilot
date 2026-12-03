"""Record current ordinary input feedback and the preserved continuous warmup failure."""
import concurrent.futures
import functools
import hashlib
import json
import os
import pathlib
import tempfile

root=pathlib.Path.cwd();read=lambda p:json.loads(pathlib.Path(p).read_text(encoding='utf8'))
key=lambda p:os.path.normcase(os.path.abspath(p))
@functools.lru_cache(maxsize=None)
def digest(p):
    with open(p,'rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
sha=lambda p:digest(key(p));hashes={}
def include(p):hashes[str(p)]=sha(p)
archives={}
for name in ['prepare','capture']:
    source=root/f'scripts/engine-product/{name}-input-composed-marker.mjs'
    archive=root/f'artifacts/engine-product/N08/{name}-input-composed-marker-v1.mjs'
    archives[(key(source),sha(archive))]=archive
def bind(mapping):
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:list(pool.map(sha,mapping))
    for p,h in mapping.items():
        if sha(p)!=h:
            archive=archives.get((key(p),h));assert archive and sha(archive)==h,p;include(archive)
        else:include(p)
previous='artifacts/engine-product/N08/presentation-load-progress-corrected-_j4d1sl1/result.json'
bind(read(previous)['hashes']);include(previous)
analysis_path='artifacts/engine-product/N08/input-composed-analysis-0t7rlt6v/result.json';analysis=read(analysis_path)
assert analysis['status']=='FUNCTIONAL_COMPOSED_INPUT_VERIFIED_CONTINUOUS_WARMUP_FAILED' and analysis['manualSamples']==4 and len(analysis['negativeControls'])==8
assert analysis['continuousInputSamples']==0 and analysis['manualRetiredOwners']==11
bind(analysis['hashes']);include(analysis_path)
stages_path='artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/capture-1Fu4Or/cold-worker-analysis.json';stages=read(stages_path)
assert len(stages['pairs'])==129 and stages['rows']==1991 and len(stages['negativeControls'])==5
bind(stages['hashes']);include(stages_path)
gates=[]
for suffix,status in [('run-Clhdaz','FAIL'),('run-iXAWH4','PASS'),('run-4Av2de','FAIL')]:
    path=root/f'artifacts/engine-functional/N08/input-composed-marker/{suffix}/result.json';g=read(path)
    assert g['status']==status and len(g['cases'])==1 and g['cases'][0]['status']==status
    assert g['skips']==g['changedInputs']==[] and len(g['failures'])==(0 if status=='PASS' else 1)
    bind(g['hashes']);bind(g['artifactHashes']);include(path);gates.append(dict(path=str(path),status=status))
failed=read('artifacts/engine-product/N08/input-composed-marker-prepared-mjn4SB/capture-LF4nN7/result.json')
assert failed['coldPixel']['rgb']==[129,129,129] and not failed['coldPixel']['visible']
assert failed['cleanupExit']==dict(code=0,signal=None) and not failed.get('forcedCleanup')
prepared_path='artifacts/engine-product/N08/input-composed-marker-prepared-GAvyuy/prepared.json';p=read(prepared_path)
assert p['inputCompanion']['identity']=='n08-input-composed-marker/2' and p['inputCompanion']['marker']=='static:mesh-816'
assert p['inputCompanion']['originalScriptsPreserved'] and p['inputCompanion']['objects']==1198 and p['inputCompanion']['actors']==32
bind(p['sourceHashes']);bind(p['artifactHashes']);bind(p['projectHashes']);include(prepared_path)
for name in ['prepare-input-composed-marker-first.mjs','capture-input-composed-marker-first.mjs','prepare-input-composed-marker-v1.mjs','capture-input-composed-marker-v1.mjs']:
    include(root/'artifacts/engine-product/N08'/name)
for name in ['capture.mjs','derivation.json']:include(root/'artifacts/engine-product/N08/input-composed-capture-adapter-BYhqNj'/name)
for path in (root/'artifacts/engine-product/N08').glob('input-composed-*.log'):
    # Never bind a writer's in-flight redirected stdout.
    if path.name!='input-composed-record.log':include(path)
for name in ['input-composed-lint','input-composed-lint-final']:
    assert not (root/f'artifacts/engine-product/N08/{name}.log').read_text(encoding='utf8').strip()
for name in ['N08-INPUT-COMPOSED-MARKER.json','N08-INPUT-COMPOSED-MARKER-V2.json']:include(root/'docs/development/contracts'/name)
for name in ['prepare-input-composed-marker.mjs','capture-input-composed-marker.mjs','analyze-input-composed-marker.py']:include(root/'scripts/engine-product'/name)
include(__file__)
record=dict(identity='n08-input-composed-progress/1',status='ORDINARY_INPUT_PIXEL_PATH_IMPLEMENTED_CONTINUOUS_OVERLOAD_RETAINED',qualification='NOT_RUN',previous=previous,
    gates=gates,inputAnalysis={k:v for k,v in analysis.items() if k!='hashes'},prepared=prepared_path,
    changes='Implemented source-bound input companion, full ordinary Studio collector in manual and600warmup/120action continuous modes, independent PNG/tint/ACK/commit validation, bounded artifacts and original teardown. Original engine/game workload source and product binaries unchanged.',
    failures=['First preparer assumed controllerAttachments from the historical fixture; current compiler exposes32bindings in command.animation. Corrected the inspection path, keeping the actual32actor/4part assertion and failure log.',
      'First capture adapter had a duplicate local deadline identifier before launch; preserved source/generated code/log and renamed only the local input deadline.',
      'First real window sawgray at the historical marker because current1024static fixture contains two objects at[1,0,15]. V2 freezes another existing unique-position object[1,0,19]; preserves all objects and original geometry, unchanged hue/visibility checks and original failure.',
      'Continuous V2 window paused atTick130 with100.719657ms debt before600warmup, so all120latency samples remain NOT_RUN. Cleanup exited0; normal-success owner-retirement assertions were not reached.'],
    findings='Four semantic input transitions produced the expected gold/blue composited pixel via ordinary SDK Tick and current renderer; independent PNG decoding, material tint, sequence, audit identity and complete5Tick ledger agree. This is functional evidence only. Later continuous failure shows Tick100-120 permit median11.5799ms versusTick121-130 median22.44135ms; main reply0.3801->2.98305ms and publish0.6243->2.74015ms. These are measured wall stages across a workload transition, not unique CPU attribution.',
    next='Target the dynamic animation transition atTick120 in Worker projection and main admission/publication. Freeze and measure the actual changed payload/owner work, implement the responsible shared-path correction, then rerun the original continuous input collector and untouched full performance profile. Keep100ms guard,600warmup/120inputs and all failures. Do not spend another turn merely repeating short fast windows.',
    limitations=['No physical keyboard/photon, full-frame/OS-present, sustained60Hz, otherDPI/preset/repetition or stability qualification. Manual upper bounds include explicit stepping and are NOT_APPLICABLE to latency budget.',
      'Only the additional companion project changes one existing material and adds a publicSDK input system. Original mixed project and all its scripts/resources remain unchanged.',
      'N06 listening remains user-deferred; actual elevated terminal for heap/ETW remains unavailable. No installation/publication or active-client replacement.'],hashes=hashes)
plan_path=root/'docs/development/ENGINE-PLAN.json';plan=read(plan_path);task=next(t for m in plan['milestones'] for t in m['tasks'] if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN' for a in task['acceptance'])
assert not any('input-composed-progress-' in path for path in task['evidence'])
out=pathlib.Path(tempfile.mkdtemp(prefix='input-composed-progress-',dir=root/'artifacts/engine-product/N08'))/'result.json'
out.write_text(json.dumps(record,ensure_ascii=False,indent=2)+'\n',encoding='utf8');task['evidence'].append(out.relative_to(root).as_posix())
task['implementation']['completed'].append('实现当前1198对象/32角色混合负载的独立输入反馈项目及普通Workbench合成像素采集：保留原脚本/资源/几何，仅新增公用SDK输入系统控制一个已有物体颜色。四次单步交替输入逐项匹配ACK、输入序号、材质值、合成PNG像素与5Tick完整账本，11个PID/出生身份正常回收，独立分析8项破坏检查通过。旧512对象标记在当前场景与另一物体重合导致灰像素失败，冻结V2改用已有唯一位置物体，原断言与失败保留。连续600Tick热身/120输入采样器已实现，但Tick130欠账100.719657ms失败，尚无延迟样本。129Tick阶段配对显示Tick120变化后主接收/发布和Worker投影增加，作为下一步整改依据，不记为资格通过。')
task['implementation']['remaining'][0]='针对Tick120动画参数变化后的动态路径整改：本轮Worker/主进程完整129Tick配对显示推进许可中位数11.5799→22.44135ms、主接收0.3801→2.98305ms、发布0.6243→2.74015ms；先冻结/测量实际变化的数据与责任方工作，实施共享路径修复，再重跑未放宽的600热身/120输入及完整性能档案。已实现并验证普通合成像素输入链路，但连续窗口Tick130过载、零延迟样本，不能用单步或短快窗口冒充资格。保留60Hz/16.7ms/100ms、全部负载/DPI/重复、内存/听音/设备待验收。'
plan_path.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
print(json.dumps(dict(result=str(out),boundFiles=len(hashes)),ensure_ascii=True))
