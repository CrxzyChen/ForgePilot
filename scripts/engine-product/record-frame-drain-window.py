"""Record a causal recovery and its visible stall, without promoting the intervention."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
previous = base/"scheduler-state-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
for p, h in old["productionSources"].items():
    bind(p, h)
contract_path = root/"docs/development/contracts/N08-FRAME-DRAIN-WINDOW.json"
contract = bound(contract_path)
assert contract["order"] == ["control-a", "hold", "control-b"]
method = read(bind(contract["methodRecord"]))
for change in method["derivation"]:
    bind(change["source"], change["sourceSha256"])
    bind(change["derived"], change["derivedSha256"])
prepared = bound(old["prepared"])
helper = bound(base/"frame-drain-helper-check.json")
assert helper["status"] == "PASS" and len(helper["cases"]) == 6 and not helper["failures"] and not helper["skips"]
comparison_path = base/"frame-drain-comparison.json"
comparison = bound(comparison_path)
assert comparison["status"] == "PIPELINE_BACKLOG_RECOVERABLE_WITH_MEASURED_ONE_SHOT_STALL"
assert not comparison["productionAdopted"] and comparison["qualification"] == "NOT_RUN"
assert len(comparison["negativeControls"]) == 6
assert comparison["stableObservedAfterCycles"] == 110 and comparison["afterCyclesWithUndrawnTree"] == 0
assert comparison["nativeTicksDuringHold"] == 4
assert comparison["longestInterventionDrawGapMs"] > comparison["holdActualMs"] >= 50
captures = []
for mode in ["control-a", "hold", "control-b"]:
    log = base/f"frame-drain-{mode}.log"
    lines = log.read_text(encoding="utf-8-sig").splitlines()
    # Resolve the actual gate printed by the collector instead of guessing IDs.
    gate_dir = Path(lines[0].split("; ", 1)[1])
    gp = gate_dir/"result.json"
    assert gate_dir.parent.name == "frame-drain-"+mode
    gate(gp)
    raw_path = Path(json.loads(next(s for s in lines if s.startswith("{")))["raw"])
    folder = raw_path.parent
    raw = bound(raw_path)
    gpu = bound(folder/"main-frame-gpu-analysis-drain-v2.json")
    browser = bound(folder/"complete-frame-analysis-drain-v2.json")
    intervention = bound(folder/"frame-drain-analysis-v2.json")
    adapter = bound(folder/"frame-drain-analysis-v2-adapter.json")
    drain = read(bind(folder/"frame-drain.json"))
    seal = read(bind(folder/"complete-frame-seal.json"))
    assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None)
    assert not raw.get("forcedCleanup") and raw["retirement"] == dict(checked=13, alive=[])
    assert raw["measurement"]["drawCallbacks"] == 4200 and raw["measurement"]["drawWindow"]["samples"] == 3600
    assert len(raw["negativeControls"]) == 12
    assert gpu["frames"] == 32 and gpu["intervals"] == 128 and len(gpu["negativeControls"]) == 8
    assert len(browser["negativeControls"]) == 8 and browser["missingFeedbackControl"]
    assert browser["zeroFrameFeedbackControl"] and browser["foreignSourceControl"]
    assert len(intervention["negativeControls"]) == 6 and not intervention["missingStates"]
    assert drain["functionsRestored"] and drain["pending"] == 0 and drain["mode"] == mode
    assert raw["pause"]["afterHold"] == dict(tick=raw["measurement"]["commits"], status="paused")
    assert raw["audioClosed"]["liveCursors"] == 0 and raw["audioClosed"]["starts"] == raw["audioClosed"]["stops"]
    assert raw["rendererHardware"]["attributes"]["preserveDrawingBuffer"]
    assert not raw["rendererHardware"]["attributes"]["desynchronized"]
    assert seal["status"] == "SEALED" and not seal["dataLossOccurred"] and 0 < seal["bytes"] <= 33554432
    for change in adapter["changes"]:
        bind(change["source"], change["sourceSha256"])
        bind(change["derived"], change["derivedSha256"])
    for p in folder.iterdir():
        if p.is_file():
            bind(p)
    captures.append(dict(mode=mode, gate=str(gp), raw=str(raw_path),
                         analysis=str(folder/"frame-drain-analysis-v2.json"),
                         measurement=raw["measurement"], joined=browser["joinedFrames"],
                         missingFeedback=browser["missingFeedback"], unassociatedGpu=browser["unassociatedGpuFrames"],
                         traceBytes=seal["bytes"]))
repair = bound(base/"frame-drain-analysis-repair.json")
assert repair["status"] == "ZERO_FRAME_FEEDBACK_RETAINED_NOT_JOINED"
failure_log = (base/"frame-drain-hold-analysis.log").read_text(encoding="utf-8-sig")
assert 'first_id["source_id"] == last_id["source_id"]' in failure_log and "AssertionError" in failure_log
for p in Path(contract["preflightBefore"]).iterdir():
    if p.is_file():
        bind(p)
for p in (root/"scripts/engine-product").glob("*frame-drain*"):
    if p.is_file():
        bind(p)
for p in base.glob("frame-drain-*.log"):
    if not any(s in p.name for s in ["-record", "-sync", "-planning", "-verification"]):
        bind(p)
assert not (base/"frame-drain-lint.log").read_text(encoding="utf-8-sig").strip()
for p in [old["failedTraceGate"], old["previousFailedWindow"]["gate"]]+[f["gate"] for f in old["previousForeignFailures"]]:
    assert read(bind(p))["status"] == "FAIL"
planpath = root/"docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="frame-drain-plan-before-", dir=base))
for prefix in ["docs/development", "public/engine-product/docs/development"]:
    for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                 "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
        p = root/prefix/name
        snapshot = archive/prefix/name
        snapshot.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, snapshot)
        bind(snapshot)
summary = (
    "在冻结control-a/hold/control-b顺序下完成一次性呈现排空因果对照，复用当前普通mixed构建："
    "每轮600预热+3600测量、4200回调，三轮共12600回调/16258原生提交/39进程正常退出，96GPU帧/384查询全回收。"
    "相同RAF诊断包装器在第8个GPU完成后触发，两个对照立即恢复，干预轮延后2个回调、7次调用共62.1ms；"
    "期间固定Tick仍推进4次，全负载/校验继续，三轮均恢复原函数且无遗留句柄。"
    "干预确实清空上一active tree积压：释放后110个合成周期、约1816.69ms内无待首次绘出树且初始deadline为LATE；"
    "两对照分别113/113与109/113周期有积压，后者4次自然短暂恢复完整保留。"
    "干预后24个主帧提交开始到浏览器反馈均值14.62725ms/P9516.2765ms，干预前31.34137ms；"
    "两个相邻对照后段均值31.36142/30.98537ms，同帧反馈BeginFrame增量由1变0，支持可恢复一刷新周期积压。"
    "但干预造成82.9ms实际画面回调间隔，完整窗口统计保留此代价；不能把诊断排空当普通输入改善或生产优化。"
    "短暂静止期间一条浏览器反馈给出0来源/0序号，旧分析器拒绝源不匹配的失败日志保留；派生分析器将此明确列为未关联，"
    "仍拒绝非零外来来源，未伪造有效呈现或放宽2us/32MiB。三轮95GPU/浏览器关联，1首边界未关联单列。"
    "6组包装器回归、每轮原12窗口/8GPU/8浏览器/缺反馈/零帧与外来来源/6干预负控及6组对照负控通过。"
    "生产、防闪烁、主屏障和普通调度未改，所有N08验收仍NOT_RUN。")
nextwork = (
    "因果对照已证明上一active tree积压可清空，短暂排空后提交到浏览器反馈减少约16.7ms且观察到1.8秒持续低延迟；"
    "停止重复确认这个机制。下一步把恢复机制限定到真实启动或生命周期边界，先检查普通Run/Pause/Resume及首次就绪的所有权，"
    "设计不在游戏进行中定时跳帧、不吞输入、可取消且不跨会话的候选；尽可能用自然静止窗口或最小呈现边界完成排空，"
    "明确首次输入、启动时间、暂停恢复与画面间隔代价。当前全局RAF包装器和62ms hold仅为诊断，不得直接移入生产。"
    "先冻结生命周期/取消/输入契约，再完成普通入口实现与相关生命周期回归、无插桩配对输入、完整游戏帧检查；"
    "若最小恢复仍造成不可接受停顿，则保留因果结果并转向输入到提交段优化。"
    "保持主屏障、RAF-only、preserveDrawingBuffer=true/desynchronized=false、0/4ms两次准备、固定Tick/全负载/全校验。"
    "3600完整帧、多档位/DPI/Player/长时资格及旧失败/131Rust忽略、听音/管理员堆暂缓不变。")
validation = dict(windows=3, callbacks=12600, measuredCallbacks=10800,
                  nativeCommits=sum(c["measurement"]["commits"] for c in captures), retired=39,
                  gpuFrames=96, gpuQueries=384, joinedFrames=sum(c["joined"] for c in captures),
                  unassociatedGpu=sum(len(c["unassociatedGpu"]) for c in captures),
                  helperCases=6, comparisonControls=6, originalControlsPerArm=12,
                  gpuControlsPerArm=8, browserControlsPerArm=8, interventionControlsPerArm=6,
                  zeroAndForeignSourceControlsPerArm=2, missingFeedbackControlPerArm=True)
assert validation["nativeCommits"] == 16258 and validation["joinedFrames"] == 95 and validation["unassociatedGpu"] == 1
report = dict(identity="n08-frame-drain-progress/1", createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=comparison["status"], productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
    previousVerification=str(previous), previousVerifiedBindings=prior["bindings"],
    productionSources=old["productionSources"], prepared=old["prepared"], contract=str(contract_path),
    captures=captures, comparison=str(comparison_path), analysisRepair=str(base/"frame-drain-analysis-repair.json"),
    validation=validation, findings=summary, next=nextwork, limitations=comparison["limitations"],
    failedTraceGate=old["failedTraceGate"], previousFailedWindow=old["previousFailedWindow"],
    previousForeignFailures=old["previousForeignFailures"], failedClockAnalysis=old["failedClockAnalysis"],
    priorOrdinary=old["priorOrdinary"], hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="frame-drain-progress-", dir=base))/"result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=report["status"])))
