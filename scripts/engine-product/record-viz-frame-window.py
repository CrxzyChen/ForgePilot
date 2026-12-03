"""Preserve the exact compositor-flow diagnostic without claiming input qualification."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
previous = base / "complete-frame-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
for path, digest in old["productionSources"].items():
    bind(path, digest)
contract = root / "docs/development/contracts/N08-VIZ-FRAME-WINDOW.json"
bound(contract)
prepared_path = base / "studio-engine-profile-prepared-0ewUVG/prepared.json"
prepared = bound(prepared_path)
assert not prepared["installed"] and not prepared["activeClientReplaced"]
folder = prepared_path.parent / "capture-QPozD9"
gatepath = root / "artifacts/engine-functional/N08/viz-frame-window/run-HbuHCh/result.json"
gate(gatepath)
raw = bound(folder / "result.json")
gpu = bound(folder / "main-frame-gpu-analysis.json")
browser = bound(folder / "complete-frame-analysis.json")
flow = bound(folder / "viz-frame-flow.json")
seal = bound(folder / "complete-frame-seal.json")
adapter = bound(folder / "viz-frame-cohort-adapter.json")
assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None)
assert not raw.get("forcedCleanup") and raw["retirement"] == dict(checked=13, alive=[])
assert raw["measurement"]["drawCallbacks"] == 4200 and raw["measurement"]["drawWindow"]["samples"] == 3600
assert len(raw["negativeControls"]) == 12
assert raw["pause"]["afterHold"] == dict(tick=raw["measurement"]["commits"], status="paused")
assert raw["audioClosed"]["liveCursors"] == 0 and raw["audioClosed"]["starts"] == raw["audioClosed"]["stops"]
assert raw["rendererHardware"]["attributes"]["preserveDrawingBuffer"]
assert not raw["rendererHardware"]["attributes"]["desynchronized"]
assert seal["status"] == "SEALED" and not seal["dataLossOccurred"] and 0 < seal["bytes"] <= 33554432
assert gpu["frames"] == 32 and gpu["intervals"] == 128 and len(gpu["negativeControls"]) == 8
assert browser["joinedFrames"] == 31 and len(browser["unassociatedGpuFrames"]) == 1
assert browser["unassociatedGpuFrames"][0]["id"] == 1
assert len(browser["negativeControls"]) == 8 and browser["missingFeedbackControl"]
assert max(browser["clock"]["offsetsUs"])-min(browser["clock"]["offsetsUs"]) <= 2
assert flow["joinedFrames"] == 31 and not flow["missing"] and not flow["unmatchedReports"]
assert flow["mainReports"] == flow["forkedReports"] == 122
assert flow["originatingVsAggregatedSurfaceDiffer"] == 31
assert flow["missedLastDeadline"] == 31
assert flow["deadlineModes"] == {"BeginImplFrameDeadlineMode::IMMEDIATE": 31}
assert len(flow["negativeControls"]) == 7
assert adapter["expectedFrames"] == 32 and adapter["expectedQueries"] == 128
for change in adapter["changes"]:
    bind(change["source"], change["sourceSha256"])
    bind(change["derived"], change["derivedSha256"])

# Reuse the exact observer class's two-case/ten-fault check. Only its configured
# cohort limit differs; the new 32-frame analysis verifies query retirement.
observer = [(p, h) for p, h in prepared["sourceHashes"].items()
            if "complete-frame-build-adapter-" in p and p.endswith("observer.ts")]
assert len(observer) == 1
old_prepared = bound(base / "studio-engine-profile-prepared-j5mygJ/prepared.json")
old_observer = [(p, h) for p, h in old_prepared["sourceHashes"].items()
                if "complete-frame-build-adapter-" in p and p.endswith("observer.ts")]
assert len(old_observer) == 1 and observer[0][1] == old_observer[0][1]
observer_gate = bound(old["observerGate"])
assert observer_gate["status"] == "PASS" and len(observer_gate["cases"]) == 2
assert not observer_gate["failures"] and not observer_gate["skips"] and not observer_gate["changedInputs"]
assert all(c["status"] == "PASS" for c in observer_gate["cases"])
assert len(observer_gate["cases"][1]["details"]["faults"]) == 10

for path in folder.iterdir():
    if path.is_file():
        bind(path)
for directory in [Path(observer[0][0]).parent, Path(adapter["changes"][0]["derived"]).parent]:
    for path in directory.iterdir():
        if path.is_file():
            bind(path)
for path in (root / "scripts/engine-product").glob("*viz-frame*"):
    if path.is_file():
        bind(path)
for name in ["viz-frame-build.log", "viz-frame-capture.log", "viz-frame-analysis.log",
             "viz-frame-flow.log", "viz-frame-lint.log"]:
    bind(base / name)
assert not (base / "viz-frame-lint.log").read_text(encoding="utf-8-sig").strip()
assert read(bind(old["failedTraceGate"]))["status"] == "FAIL"
assert read(bind(old["previousFailedWindow"]["gate"]))["status"] == "FAIL"
for failure in old["previousForeignFailures"]:
    assert read(bind(failure["gate"]))["status"] == "FAIL"

planpath = root / "docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="viz-frame-plan-before-", dir=base))
planaliases = []
for prefix in ["docs/development", "public/engine-product/docs/development"]:
    for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                 "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
        path = root / prefix / name
        snapshot = archive / prefix / name
        snapshot.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(path, snapshot)
        bind(snapshot)
        planaliases.append(dict(path=str(path), snapshot=str(snapshot), expectedSha256=hashes[str(snapshot)]))

summary = (
    "当前typed-clock普通mixed入口完成32GPU主帧/128区间+cc/viz/benchmark帧流诊断，"
    "原4200回调/3600测量/5319提交、12原负控、暂停/音频及13进程正常退出通过；trace10,955,252字节，未放宽32MiB。"
    "首GPU边界单列，其余31帧以Browser BeginFrame来源/序号关联完整PipelineReporter，再以display ID关联交换与surface聚合；"
    "保留122完整与122 FORKED部分报告，正确处理复用的async track ID及超过2^53的整数，禁止最近时间匹配。"
    "31帧的起始surface与最终聚合surface均不同，最终聚合来自下一BeginFrame，未将两者冒充相同资源。"
    "Render结束到反馈平均26.9072ms逐帧守恒：激活后至提交9.3994ms，交换后至反馈15.7689ms，合计93.54%；"
    "其余提交/激活/交换工作合计约1.739ms。激活等待区间内主线程GC重叠平均0.4662ms，"
    "已追踪主线程任务重叠6.7953ms，只描述重叠、不声称它们导致合成等待。31帧均IMMEDIATE截止且上一截止未完成标记为true；"
    "该状态有多种触发条件，不能当作CPU或GC过慢的证明。本轮类别没有反序列化事件，不能记为零成本。"
    "32帧队列时钟仍使用显式标记/原2us约束；8GPU+8浏览器+缺反馈控制+7帧流负控通过，"
    "完全相同观察器SHA复用原2组/10故障回归。生产、防闪烁与主屏障均未改，未采用优化，N08所有验收仍NOT_RUN。")
nextwork = (
    "当前31同帧Render后26.91ms的93.54%已归为激活等下一提交9.40ms与交换后等反馈15.77ms；"
    "停止把它笼统归给GPU执行、GC或反序列化。下一步核对实际Chromium合成调度进入IMMEDIATE的状态原因："
    "active_tree_needs_first_draw、等待主帧/树、优先级及截止期估计，区分正常流水线与可恢复的持续上一帧积压；"
    "仅在有可检验因果假设时增加有界scheduler状态采样，不能仅重复当前时间测量。"
    "不要用跳过校验/降低负载/取消同步合成、发布到RAF外、gl.finish或flush搬移追求数字。"
    "候选必须先证明普通入口可消除实际等待，再进行配对输入/完整游戏帧验证，且保持不闪烁；"
    "目前仍无本轮普通输入改善证据，浏览器反馈不证明特定Tick实际可见或物理scanout。"
    "保留固定Tick、主屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms两任务。"
    "3600完整帧、多档位/DPI/Player/长时资格待做；此前容量/时钟/宿主欠账/GPUexit34/132ms普通失败、"
    "131Rust忽略以及听音/管理员堆权限暂缓均保留。")
report = dict(
    identity="n08-viz-frame-progress/1", createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status="CURRENT_POST_RENDER_WAIT_LOCATED_IN_COMPOSITOR_PIPELINE", productionChanged=False,
    qualification="NOT_RUN", previousVerification=str(previous), previousVerifiedBindings=prior["bindings"],
    productionSources=old["productionSources"], historicalSourceBindings=planaliases,
    contract=str(contract), prepared=str(prepared_path), gate=str(gatepath), raw=str(folder/"result.json"),
    gpu=str(folder/"main-frame-gpu-analysis.json"), browser=str(folder/"complete-frame-analysis.json"),
    flow=str(folder/"viz-frame-flow.json"), adapter=str(folder/"viz-frame-cohort-adapter.json"),
    observerReuse=dict(gate=old["observerGate"], current=observer[0][0], prior=old_observer[0][0],
                       sha256=observer[0][1], reason="Same observer implementation and runtime; new cohort retirement separately checked."),
    validation=dict(completeWindows=1, drawCallbacks=4200, measuredCallbacks=3600, nativeCommits=5319,
                    normalRetirements=13, gpuFrames=32, gpuQueriesCreatedAndDeleted=128, joinedFrames=31,
                    unassociatedGpuFrames=1, missingBrowserFeedback=len(browser["missingFeedback"]),
                    boundaryBrowserFrames=len(browser["boundaryFrames"]),
                    originalControls=12, gpuControls=8, browserControls=8, missingFeedbackControl=True, flowControls=7),
    parts=flow["parts"], partsShare=flow["partsShare"],
    mainThreadGcOverlapDuringActivationWait=flow["gcOverlapDuringActivationWaitMs"],
    mainThreadTracedOverlapDuringActivationWait=flow["tracedMainOverlapDuringActivationWaitMs"],
    browserClock=browser["clock"], measurement=raw["measurement"], traceBytes=seal["bytes"],
    previousFailedWindow=old["previousFailedWindow"], previousForeignFailures=old["previousForeignFailures"],
    failedTraceGate=old["failedTraceGate"], failedClockAnalysis=old["failedClockAnalysis"],
    priorOrdinary=old["priorOrdinary"],
    externalSourceAudit=dict(
        electronDependency="https://raw.githubusercontent.com/electron/electron/v44.1.1/DEPS",
        chromiumStateMachine="https://raw.githubusercontent.com/chromium/chromium/152.0.7977.65/cc/scheduler/scheduler_state_machine.cc",
        observation="IMMEDIATE has multiple state conditions; missed-deadline means pending pipeline work, not CPU duration. No Chromium setting changed."),
    visual=dict(path=str(folder/"workbench.png"),
                observation="Paused Studio shell and scene intact; one still image cannot establish temporal no-flicker acceptance."),
    findings=summary, next=nextwork,
    limitations=flow["limitations"]+["No deserialization events in this category set; this does not establish zero deserialization cost."],
    hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="viz-frame-progress-", dir=base)) / "result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), status=report["status"], bindings=len(hashes))))
