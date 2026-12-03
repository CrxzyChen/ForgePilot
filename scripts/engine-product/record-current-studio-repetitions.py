"""Bind all current Studio repetitions without promoting phase qualification."""
from pathlib import Path
import shutil
import sys

exec(compile(Path('scripts/engine-product/record-screenshot-observer-control.py').read_text(encoding='utf-8').split('previous=base/')[0], 'record-screenshot-observer-control.py', 'exec'))

matrixpath=Path(sys.argv[1]).resolve()
analysispath=matrixpath.parent/'analysis.json'
matrix=read(matrixpath);analysis=read(analysispath)
assert matrix['status']=='NINE_CURRENT_STUDIO_ORDINARY_WINDOWS_VERIFIED'
assert analysis['status']=='THREE_REPETITIONS_EACH_CURRENT_STUDIO_PRESET_COVERED'
assert matrix['qualification']==analysis['qualification']=='NOT_RUN'
assert analysis['windows']==9 and analysis['drawCallbacks']==37800
assert analysis['nativeMeasuredIntervals']==analysis['drawMeasuredSamples']==32400
assert analysis['originalNegativeControlExecutions']==108 and len(analysis['negativeControls'])==9

aliases={};original_bind=bind
archive=Path(tempfile.mkdtemp(prefix='studio-repetitions-plan-before-',dir=base))
for prefix in ['docs/development','public/engine-product/docs/development']:
    for name in ['ENGINE-DEVELOPMENT.md','ENGINE-CHECKLIST.md','ENGINE-BASELINE.md','ENGINE-BASELINE.json','ENGINE-PLAN.json','RESET-RECORD.md']:
        p=root/prefix/name;s=archive/prefix/name;s.parent.mkdir(parents=True,exist_ok=True);shutil.copyfile(p,s)
        original_bind(s);aliases[(str(p.resolve()),hashes[str(s.resolve())])]=str(s.resolve())

def bind(path,expected=None):
    return original_bind(aliases.get((str(Path(path).resolve()),expected),path),expected)

previouspath=base/'palette-joint-reuse-final-verification.json'
previous=bound(previouspath)
assert previous['status']=='PALETTE_JOINT_REUSE_PROMOTED_ORDINARY_VERIFIED'
contractpath=root/'docs/development/contracts/N08-CURRENT-STUDIO-REPETITIONS.json'
contract=bound(contractpath);bound(matrixpath);bound(analysispath)
for path in matrix['prepared'].values():bound(path)
hardwarebefore=bound(matrix['hardware']);hardwareafter=bound(matrixpath.parent/'hardware-after.json')
assert hardwarebefore['id']==hardwareafter['id']==read(root/'docs/design/R16-MEASUREMENT-CONTRACT.json')['reference']['id']
retired=0
for row in matrix['runs']:
    gate(row['gate']);raw=bound(row['raw'])
    assert raw['status']=='PASS' and raw['exit']==dict(code=0,signal=None) and not raw.get('forcedCleanup')
    count=len(raw['runningProcesses']['processes'])
    assert raw['retirement']==dict(checked=count,alive=[]) and row['normalRetirements']==count
    retired+=count
assert retired==analysis['normalRetirements']
visuals=[]
for preset,repetition in [('mixed',2),('3d',2),('2d',1)]:
    row=next(r for r in matrix['runs']if r['preset']==preset and r['repetition']==repetition)
    image=bind(Path(row['raw']).parent/'workbench.png')
    visuals.append(dict(preset=preset,repetition=repetition,path=str(image),
        observation='Paused fixture and Studio shell visible; no blank viewport or error overlay in this still. Not a temporal flicker test.'))
for name in ['collect-current-studio-repetitions.mjs','analyze-current-studio-repetitions.py','record-current-studio-repetitions.py','verify-current-studio-repetitions.py']:
    bind(root/'scripts/engine-product'/name)
for name in ['studio-repetitions-collection.log','studio-repetitions-3d-build.log','studio-repetitions-2d-build.log','studio-repetitions-lint.log']:
    bind(base/name)
report=dict(identity='n08-current-studio-repetitions-progress/1',createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=analysis['status'],productionChanged=False,qualification='NOT_RUN',
    previousVerification=str(previouspath),contract=str(contractpath),matrix=str(matrixpath),analysis=str(analysispath),
    stillImageReview=visuals,
    historicalSourceBindings=[dict(path=p,expectedSha256=h,snapshot=s)for(p,h),s in aliases.items()],
    validation=dict(windows=9,originalCases=9,drawCallbacks=37800,nativeMeasuredIntervals=32400,drawMeasuredSamples=32400,
                    normalRetirements=retired,originalNegativeControlExecutions=108,matrixNegativeControls=9,failures=0,skips=0),
    wholeWindowAttempts=analysis['wholeWindowAttempts'],wholeWindowPending=analysis['wholeWindowPending'],
    presets=analysis['presets'],limitations=analysis['limitations']+[
        'No new human whole-Studio flicker acceptance. Original controller preservation and desynchronized=false verified in every relevant window.',
        'Input qualification is separate; these nine windows do not contain new input-P95 measurements.',
        'Hearing deferred, heap privilege absent, 131 Rust ignores and historical failures remain unchanged.'],
    next='Use current baseline for remaining frame-wait optimization and Player/relevant-DPI qualification; do not infer full-frame or OS-scanout acceptance from native commit rate.',
    hashes=hashes)
out=Path(tempfile.mkdtemp(prefix='studio-repetitions-progress-',dir=base))/'result.json'
out.write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')

planpath=root/'docs/development/ENGINE-PLAN.json';plan=read(planpath)
task=next(t for m in plan['milestones']for t in m['tasks']if t['id']=='N08-02')
assert task['status']=='IMPLEMENTING' and all(a['status']=='NOT_RUN'for a in task['acceptance'])
task['evidence'].append(out.relative_to(root).as_posix())
ranges=[]
for preset,rows in analysis['presets'].items():
    ranges.append(f"{preset}绘制回调P95 {min(r['callbackP95Ms']for r in rows):.3f}–{max(r['callbackP95Ms']for r in rows):.3f}ms，回调间隔P95 {min(r['cadenceP95Ms']for r in rows):.3f}–{max(r['cadenceP95Ms']for r in rows):.3f}ms")
task['implementation']['completed'].append(
    '当前矩阵乘积复用生产版本已补齐Studio普通入口mixed/3d/2d各三次独立窗口，1280×720、DPI1、原完整负载不变；9个原门禁病例无失败/跳过，37800绘制回调、32400原生测量间隔、32400绘制测量样本，'
    f'{retired}个PID/出生身份正常回收，108次原负控及9项矩阵负控通过。'+'；'.join(ranges)+
    f"。全窗口绘制尝试{analysis['wholeWindowAttempts']}次、未完成{analysis['wholeWindowPending']}次，包含预热；不是GPU执行时间归因。"+
    '。原生提交速率与画面回调间隔分别报告，未增加60Hz容差、未推导60FPS；每轮暂停保持/音频关闭通过，3D/mixed保留缓冲及全部非直接呈现属性不变。此次无生产改动、无新增人工整窗闪烁验收。Player/相关DPI/完整帧与输入/长时资格仍待完成，N08 A1/A2/A3保持NOT_RUN。')
task['implementation']['remaining'][0]=(
    '当前Studio 1280×720 DPI1的mixed/3d/2d各三轮普通窗口已完成；不能重复列为未测，也不能扩大为全宿主/设备或完整画面资格。继续基于当前矩阵乘积复用生产基线处理剩余GPU提交与完成观察等待，补齐Player/相关DPI及完整帧、输入和长时验收。保持完整负载、验证、固定Tick、主帧屏障、RAF-only、3D/mixed preserveDrawingBuffer=true、desynchronized=false、0/4ms最大两任务与一次输入替换。先前生产输入P95 85.6878ms/max110.9759ms保留，本轮不重测输入。N08 A1/A2/A3 NOT_RUN；听音/堆特权/131Rust忽略/历史失败保留。')
planpath.write_text(json.dumps(plan,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps(dict(path=str(out),bindings=len(hashes),status=report['status'],validation=report['validation'])))
