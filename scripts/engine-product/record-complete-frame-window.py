"""Bind current warm CPU/GPU/browser measurements and preserve both instrumentation failures."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
previous = base / "poll-flush-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
production = old["productionSources"]
for path, digest in production.items():
    bind(path, digest)
contracts = []
for name in ["N08-COMPLETE-FRAME-WINDOW", "N08-COMPLETE-FRAME-WINDOW-V2", "N08-COMPLETE-FRAME-WINDOW-V3"]:
    path = root / "docs/development/contracts" / f"{name}.json"
    contracts.append(str(path))
    bound(path)
failed_gate = root / "artifacts/engine-functional/N08/complete-frame-window/run-O3dMe2/result.json"
failed = bound(failed_gate)
assert failed["status"] == "FAIL" and len(failed["failures"]) == 1 and not failed["skips"]
assert "assert(bytes<=33554432)" in failed["failures"][0]["error"]
failed_folder = base / "studio-engine-profile-prepared-1Bqp5M/capture-VZaruz"
failed_raw = read(bind(failed_folder / "result.json"))
assert failed_raw["status"] == "FAIL" and failed_raw["cleanupExit"] == dict(code=0, signal=None)
assert not failed_raw.get("forcedCleanup")
for name in ["complete-frame-trace.json", "main-frame-gpu.json", "complete-frame-config.json"]:
    bind(failed_folder / name)
retirement_path = base / "complete-frame-failed-retirement-_mmdq8xj/result.json"
retirement = read(bind(retirement_path))
bind(retirement["raw"], retirement["rawSha256"])
bind(retirement["helper"], retirement["helperSha256"])
bind(retirement_path.parent / "owners.json")
assert retirement["checked"] == 13 and not retirement["alive"]

captures = []
for gate_name, run, folder_name in [
    ("complete-frame-window-v2", "run-uzGKQF", "studio-engine-profile-prepared-1Bqp5M/capture-ipSuIu"),
    ("complete-frame-window-v3", "run-4eWTk9", "studio-engine-profile-prepared-j5mygJ/capture-8lcL1X"),
]:
    gp = root / "artifacts/engine-functional/N08" / gate_name / run / "result.json"
    gate(gp)
    folder = base / folder_name
    raw = bound(folder / "result.json")
    gpu = bound(folder / "main-frame-gpu-analysis.json")
    seal = bound(folder / "complete-frame-seal.json")
    assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None)
    assert raw["retirement"] == dict(checked=13, alive=[]) and not raw.get("forcedCleanup")
    assert raw["measurement"]["drawCallbacks"] == 4200 and raw["measurement"]["drawWindow"]["samples"] == 3600
    assert len(raw["negativeControls"]) == 12 and len(gpu["negativeControls"]) == 8
    assert raw["pause"]["afterHold"] == dict(tick=raw["measurement"]["commits"], status="paused")
    assert raw["audioClosed"]["liveCursors"] == 0 and raw["audioClosed"]["starts"] == raw["audioClosed"]["stops"]
    assert raw["rendererHardware"]["attributes"]["preserveDrawingBuffer"] and not raw["rendererHardware"]["attributes"]["desynchronized"]
    assert seal["status"] == "SEALED" and not seal["dataLossOccurred"] and seal["bytes"] <= 33554432
    assert gpu["frames"] == 128 and gpu["intervals"] == 512
    for path in folder.iterdir():
        if path.is_file():
            bind(path)
    captures.append(dict(gate=str(gp), raw=str(folder / "result.json"),
                         gpu=str(folder / "main-frame-gpu-analysis.json"), traceBytes=seal["bytes"],
                         measurement=raw["measurement"], hardware=raw["rendererHardware"]))
folder = Path(captures[1]["raw"]).parent
analysis_path = folder / "complete-frame-analysis.json"
analysis = bound(analysis_path)
tail_path = folder / "complete-frame-feedback-tail.json"
tail = bound(tail_path)
assert analysis["status"] == "CURRENT_WARM_GPU_CPU_BROWSER_FEEDBACK_SEPARATED"
assert analysis["joinedFrames"] == 127 and len(analysis["unassociatedGpuFrames"]) == 1
assert analysis["unassociatedGpuFrames"][0]["id"] == 1
assert len(analysis["browserFrames"]) == 240 and len(analysis["missingFeedback"]) == 3
assert len(analysis["boundaryFrames"]) == 1
assert len(analysis["negativeControls"]) == 8 and analysis["missingFeedbackControl"]
assert max(analysis["clock"]["offsetsUs"])-min(analysis["clock"]["offsetsUs"]) <= 2
assert tail["status"] == "SAME_FRAME_FENCE_TO_BROWSER_FEEDBACK_CONSERVED"
assert tail["pairedFrames"] == tail["readyBeforeFeedback"] == 127 and len(tail["negativeControls"]) == 4
assert tail["gameSubmissionFeedbackCadenceMs"]["p95"] > 16.7
assert tail["parts"]["observedReadyToFeedbackMs"]["minimum"] > 0

clock_failure_path = Path(read(contracts[2])["failure"])
clock_failure = read(bind(clock_failure_path))
assert max(clock_failure["offsetsUs"])-min(clock_failure["offsetsUs"]) == 10
for path, digest in clock_failure["snapshots"].items():
    bind(path, digest)
assert not (Path(captures[0]["raw"]).parent / "complete-frame-analysis.json").exists()
observer_gate = root / "artifacts/engine-functional/N08/complete-frame-observer/run-KDRevj/result.json"
observer = bound(observer_gate)
assert observer["status"] == "PASS" and len(observer["cases"]) == 2
assert not observer["failures"] and not observer["skips"] and not observer["changedInputs"]
assert all(c["status"] == "PASS" for c in observer["cases"])
assert len(observer["cases"][1]["details"]["faults"]) == 10
for folder_pattern in ["complete-frame-build-adapter-*", "complete-frame-capture-adapter-*", "complete-frame-observer-check-*"]:
    for directory in base.glob(folder_pattern):
        for path in directory.iterdir():
            if path.is_file():
                bind(path)
for path in base.glob("complete-frame-*.log"):
    if not any(token in path.name for token in ["-record", "-sync", "-planning", "-verification"]):
        bind(path)
assert not (base / "complete-frame-lint.log").read_text(encoding="utf-8-sig").strip()
for pattern in ["*complete-frame*.mjs", "*complete-frame*.py"]:
    for path in (root / "scripts/engine-product").glob(pattern):
        bind(path)
assert read(bind(old["previousFailedWindow"]["gate"]))["status"] == "FAIL"
for row in old["observations"]:
    assert read(bind(row["gate"]))["status"] == "FAIL"

planpath = root / "docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="complete-frame-plan-before-", dir=base))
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
    "当前typed-clock普通mixed入口完成预热后128主帧/512 GPU区间与浏览器反馈联合诊断，"
    "原4200回调/3600测量/5326提交、12原负控、暂停/音频/13进程正常退出通过；"
    "实测RTX3060Laptop/ANGLE D3D11，preserveDrawingBuffer=true、desynchronized=false。"
    "128 GPU帧全部与实际draw匹配；127帧再与同一Browser Render/Presentation精确关联，"
    "两端显式时钟标记偏移差1us；1首GPU边界未关联、3缺反馈、1边界浏览器帧单列。"
    "127配对帧CPU回调P956.9ms、GPU区间P955.06368ms、浏览器Render P958.068ms，"
    "提交开始至浏览器反馈P9532.9825ms。逐同帧四段守恒：127帧均先观察到GPU ready再收到反馈，"
    "ready后至反馈平均23.2699/P9527.6205ms，不能继续把该段归为GPU执行。"
    "含游戏提交的反馈间隔P9533.375ms，全部浏览器反馈间隔P9516.831ms；不能用Studio重复画面反馈冒充60Hz游戏更新，"
    "也不能把浏览器管线延迟当作帧间隔或物理scanout。原8GPU+新8关联+缺反馈控制+4尾段负控通过；"
    "确切构建观察器原2组含10故障回归通过。首轮宽类别trace超32MiB失败，改删gpu/toplevel类别仍保留上限；"
    "第二轮窗口/GPU通过但隐式标记偏移差10us被原2us门槛拒绝；改用既有显式startTime标记，未放宽容差。"
    "两次完整窗口共8400回调/1024区间回收，首失败另按出生身份检查13进程已退出，不能补写该失败为PASS。"
    "生产未改、无新普通输入或性能优化采用，全部N08验收仍NOT_RUN。")
nextwork = (
    "当前主要交付缺口是完整游戏更新/呈现：127同帧GPU ready后到浏览器反馈平均23.27ms，"
    "含游戏提交反馈间隔P9533.375ms，GPU P955.06ms与CPU回调6.9ms本身不能解释它。"
    "后续先核对既有浏览器合成/帧截止期证据，再用有界Viz/cc帧身份流区分Render后合成队列、"
    "BeginFrame选择与游戏准备错过刷新时机；保留当前显式performance.mark startTime与2us误差门槛。"
    "不要重复已否决的准入微优化/查询删除/flush搬移，不关闭正常同步合成或重启用户客户端。"
    "本轮仅128帧诊断且浏览器反馈不证明特定Tick实际可见；仍需3600完整帧、普通输入、多档位/DPI/Player/长时资格。"
    "保持固定Tick、全负载校验、主屏障、RAF-only、preserveDrawingBuffer=true、desynchronized=false、0/4ms两任务；"
    "旧宿主欠账、foreignTF GPUexit34、132ms等普通失败、131Rust忽略与听音/管理员堆权限暂缓保留。")
report = dict(
    identity="n08-complete-frame-progress/1", createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status="CURRENT_GPU_READY_PRECEDES_BROWSER_FEEDBACK_TAIL_MEASURED",
    productionChanged=False, qualification="NOT_RUN", previousVerification=str(previous),
    previousVerifiedBindings=prior["bindings"], productionSources=production, historicalSourceBindings=planaliases,
    contracts=contracts, captures=captures, analysis=str(analysis_path), feedbackTail=str(tail_path),
    observerGate=str(observer_gate), failedTraceGate=str(failed_gate), failedTraceRetirement=str(retirement_path),
    failedClockAnalysis=str(clock_failure_path), previousFailedWindow=old["previousFailedWindow"],
    previousForeignFailures=old["observations"], priorOrdinary=old["priorOrdinary"],
    validation=dict(completeWindows=2, drawCallbacks=8400, normalRetirements=26, failedWindowPostRetirements=13,
                    gpuFrames=256, gpuQueriesCreatedAndDeleted=1024, finalJoinedFrames=127,
                    finalUnassociatedGpuFrames=1, finalMissingFeedback=3, finalBoundaryBrowserFrames=1,
                    gpuControlsPerWindow=8, originalControlsPerWindow=12, browserControls=8,
                    missingFeedbackControl=True, tailControls=4, observerCases=2, observerFaults=10),
    pairedMetrics=analysis["pairedMetrics"], feedbackCadenceMs=analysis["feedbackCadenceMs"],
    gameSubmissionFeedbackCadenceMs=tail["gameSubmissionFeedbackCadenceMs"],
    sameFrameParts=tail["parts"], readyBeforeFeedback=127, clock=analysis["clock"],
    visual=dict(path=str(folder / "workbench.png"),
                observation="Paused shell and neutral scene intact; still image is not temporal flicker acceptance."),
    findings=summary, next=nextwork, limitations=analysis["limitations"]+tail["limitations"], hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="complete-frame-progress-", dir=base)) / "result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), status=report["status"], bindings=len(hashes))))
