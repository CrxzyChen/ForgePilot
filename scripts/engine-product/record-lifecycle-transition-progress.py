"""Retain the complete candidate chain and reject non-durable compositor recovery."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
previous = base/"frame-drain-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
for p, h in old["productionSources"].items():
    bind(p, h)
assert not (root/"studio/electron/renderer/runtime-presentation-transition.ts").exists()


def capture(log_name, expected_task):
    log = bind(base/log_name)
    lines = log.read_text(encoding="utf-8-sig").splitlines()
    gp = Path(next(s.split("; ", 1)[1] for s in lines if s.startswith("PASS "))) / "result.json"
    assert gp.parent.parent.name == expected_task
    gate(gp)
    rp = Path(json.loads(next(s for s in lines if s.startswith("{")))["raw"])
    raw = read(bind(rp))
    assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None)
    assert not raw.get("forcedCleanup") and not raw["retirement"]["alive"]
    return dict(gate=str(gp), raw=str(rp), report=raw)


contract_path = root/"docs/development/contracts/N08-LIFECYCLE-READY-PRESENTATION.json"
contract = read(bind(contract_path))
for group in ["sourceHashes", "implementationHashes"]:
    for p, h in contract[group].items():
        bind(p, h)
unit = bound(contract["candidateCheck"])
assert unit["status"] == "PASS" and len(unit["cases"]) == 14 and not unit["failures"] and not unit["skips"]
types_path = Path(read(base/"lifecycle-ready-types.log")["path"])
types = bound(types_path)
assert types["status"] == "PASS" and not types["diagnostics"]
ui = capture("lifecycle-ready-ui.log", "lifecycle-ready-ui")
assert len(ui["report"]["lifecycle"]["cases"]) == 7
assert ui["report"]["retirement"] == dict(checked=19, alive=[])
assert ui["report"]["audioClosed"] == dict(starts=7, stops=7, contexts=[], liveCursors=0)

inputs = []
for mode, task in [("control", "lifecycle-ready-input-control"),
                   ("candidate-a", "lifecycle-ready-input-candidate"),
                   ("candidate-b", "lifecycle-ready-input-candidate")]:
    item = capture(f"lifecycle-ready-input-{mode}.log", task)
    raw = item.pop("report")
    assert len(raw["inputs"]) == 120 and raw["retirement"] == dict(checked=13, alive=[])
    assert raw["webglContext"]["preserveDrawingBuffer"] and not raw["webglContext"]["desynchronized"]
    analysis_path = Path(item["raw"]).parent/"input-latency-analysis.json"
    # Current queue validator writes a distinct evidence file.
    current = Path(item["raw"]).parent/"current-queue-input-validation.json"
    if current.exists():
        analysis_path = current
    analysis = bound(analysis_path)
    assert analysis["status"] == "COLLECTION_VALIDATED" and analysis["budget"] == "PASS"
    assert analysis["upperBoundMs"]["samples"] == 120 and len(analysis["negativeControls"]) == 5
    inputs.append(dict(**item, mode=mode, analysis=str(analysis_path),
                       upperBoundMs=analysis["upperBoundMs"], nativeCommits=analysis["commits"],
                       transition=raw.get("lifecycleTransition")))
control = inputs[0]["upperBoundMs"]["p95"]
assert all(i["upperBoundMs"]["p95"] <= min(100, control+5) for i in inputs[1:])

window = capture("lifecycle-ready-window.log", "lifecycle-ready-window")
raw = window.pop("report")
folder = Path(window["raw"]).parent
analysis = bound(folder/"lifecycle-transition-analysis.json")
gpu = bound(folder/"main-frame-gpu-analysis-drain-v2.json")
browser = bound(folder/"complete-frame-analysis-drain-v2.json")
method = read(bind(folder/"lifecycle-ready-analysis-method.json"))
bind(method["source"], method["sourceSha256"])
bind(method["generated"], method["generatedSha256"])
for change in method["gpuBrowserDerivation"]:
    bind(change["source"], change["sourceSha256"])
    bind(change["derived"], change["derivedSha256"])
assert raw["measurement"]["drawCallbacks"] == 4200 and raw["measurement"]["drawWindow"]["samples"] == 3600
assert len(raw["negativeControls"]) == 12 and raw["retirement"] == dict(checked=13, alive=[])
assert raw["transitionBeforePause"]["holds"] == raw["transitionBeforePause"]["releases"] == 1
assert not raw["transitionAfterPause"]["pending"] and raw["transitionAfterPause"]["phase"] == "IDLE"
assert gpu["frames"] == 32 and gpu["intervals"] == 128 and len(gpu["negativeControls"]) == 8
assert len(browser["negativeControls"]) == 8 and browser["missingFeedbackControl"]
assert browser["zeroFrameFeedbackControl"] and browser["foreignSourceControl"]
assert len(analysis["negativeControls"]) == 5 and not analysis["missingStates"]
assert analysis["frames"] == 122 and analysis["undrawnActiveTree"] == 121
assert analysis["initialDeadlineModes"] == {
    "BeginImplFrameDeadlineMode::IMMEDIATE": 121, "BeginImplFrameDeadlineMode::LATE": 1}
assert analysis["joinedFrames"] == 31 and len(analysis["unassociatedGpuFrames"]) == 1
assert len(analysis["missingFeedback"]) == 3
assert analysis["pairedMetrics"]["submissionStartToFeedbackMs"]["mean"] > 30
seal = read(bind(folder/"complete-frame-seal.json"))
assert seal["status"] == "SEALED" and not seal["dataLossOccurred"] and seal["bytes"] <= 33554432
window.update(analysis=str(folder/"lifecycle-transition-analysis.json"), measurement=raw["measurement"],
              schedulerFrames=122, undrawnActiveTree=121,
              submissionStartToFeedbackMs=analysis["pairedMetrics"]["submissionStartToFeedbackMs"],
              traceBytes=seal["bytes"])

# Retain earlier version measurements without assigning them to the final candidate.
earlier = []
for log, task in [("lifecycle-transition-capture-v2.log", "lifecycle-transition-window"),
                  ("lifecycle-transition-input-control.log", "lifecycle-input-control"),
                  ("lifecycle-transition-input-candidate-a.log", "lifecycle-input-candidate"),
                  ("lifecycle-transition-input-candidate-b.log", "lifecycle-input-candidate")]:
    item = capture(log, task)
    r = item.pop("report")
    item["measurement"] = r["measurement"]
    earlier.append(item)
early_analysis = bound(base/"studio-engine-profile-prepared-eHAI8g/capture-xAXYL2/lifecycle-transition-analysis.json")
assert early_analysis["undrawnActiveTree"] == 14 and early_analysis["frames"] == 122
assert early_analysis["pairedMetrics"]["submissionStartToFeedbackMs"]["mean"] < 16
failures = []
for log_name in ["lifecycle-transition-ui.log", "lifecycle-transition-ui-v2.log",
                 "lifecycle-scoped-ui.log", "lifecycle-scoped-ui-debug-capture.log",
                 "lifecycle-scoped-ui-drained.log", "lifecycle-scoped-ui-reason.log"]:
    log = bind(base/log_name)
    lines = log.read_text(encoding="utf-8-sig").splitlines()
    gp = Path(next(s.split("; ", 1)[1] for s in lines if s.startswith("FAIL "))) / "result.json"
    failed = read(bind(gp))
    assert failed["status"] == "FAIL" and len(failed["failures"]) == 1
    rp = Path(json.loads(next(s for s in lines if s.startswith("{")))["raw"])
    r = read(bind(rp))
    assert r["status"] == "FAIL" and r["cleanupExit"] == dict(code=0, signal=None)
    assert not r.get("forcedCleanup")
    failures.append(dict(gate=str(gp), raw=str(rp), error=r["error"],
                         completedScenarios=len(r.get("lifecyclePartial", [])),
                         cleanupExit=r["cleanupExit"], allOwnersRetirement="NOT_RECORDED_FOR_FAILED_ATTEMPT"))
for name in ["lifecycle-transition-inactive-build.json", "lifecycle-transition-ui-target-failure.json",
             "lifecycle-transition-ui-restart-failure.json", "lifecycle-transition-source-analysis-repair.json"]:
    record = read(bind(base/name))
    for copy in record.get("copies", {}).values():
        bind(copy.get("path", copy.get("snapshot")), copy["sha256"])
for pattern in ["*lifecycle-transition*", "*lifecycle-scoped*", "*lifecycle-ready*", "runtime-presentation-transition*"]:
    for p in (root/"scripts/engine-product").glob(pattern):
        if p.is_file():
            bind(p)
for p in (root/"docs/development/contracts").glob("N08-LIFECYCLE-*.json"):
    bind(p)
for p in base.glob("lifecycle-*.log"):
    if not any(s in p.name for s in ["-record", "-planning", "-sync", "-verification"]):
        bind(p)
for name in ["lifecycle-ready-lint.log", "lifecycle-transition-input-lint-fixed.log"]:
    assert not (base/name).read_text(encoding="utf-8-sig").strip()

planpath = root/"docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="lifecycle-transition-plan-before-", dir=base))
for prefix in ["docs/development", "public/engine-product/docs/development"]:
    for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                 "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
        p = root/prefix/name
        snapshot = archive/prefix/name
        snapshot.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, snapshot)
        bind(snapshot)
summary = (
    "完成限定启动/恢复的单RAF呈现让步候选，普通Workbench/store/viewport入口隔离构建；未写入生产源码。"
    "补齐14项取消/旧回调/会话归属/首帧资源等待回归和完整TS图检查，7项真实Electron生命周期场景通过，"
    "覆盖工具栏暂停恢复、NativeGameUi真实输入桥（合成DOM按下及CDP抬起）、失焦、隐藏视口继续Tick、冷重启、"
    "真实WebGL上下文丢失恢复、停止无复活；19进程正常退出，音频7次启动/7次停止。"
    "冻结control/candidate-a/candidate-b普通120输入对照：P95分别93.1821/80.3011/84.6031ms，"
    "各120全样本/原5负控/13进程退出通过；候选最大100.5859/103.4069ms保留，不能说所有输入小于100ms。"
    "但最终4200回调（600预热+3600测量）/5338原生提交、32GPU帧/128查询窗口提供反例："
    "让步确实执行并释放一次，预热后122个合成周期121个仍有上一active tree待首次绘出，初始deadline IMMEDIATE，"
    "31个GPU/浏览器关联帧提交到反馈均值30.54634ms/P9533.0085ms，1首边界和3缺反馈保留；"
    "画面回调间隔P9533.3ms/最大53.8ms。早期候选曾有108/122 LATE及15.1275ms均值，但最终版本不能稳定维持恢复。"
    "因此拒绝将单RAF生命周期让步推广，120输入改善仅作为版本/窗口证据，不据此宣称持续管线优化。"
    "完整保留构建漏返回导致未触发、分析器来源ID表示差异、错误输入目标、暂停ACK前尾Tick及冷启动可见性/资源未就绪取消等失败。"
    "最终候选修复初始可见性、旧会话取消及无排队的首帧等待，原错误显示/验证不变；这些候选仍留在隔离验证目录。"
    "生产及防闪烁设置不变，N08三项验收仍NOT_RUN。")
nextwork = (
    "停止重复单RAF或更长固定启动hold的推广尝试：当前候选功能/窄输入标准通过，但预热后121/122周期再次积压，"
    "持续恢复不成立，生产保持原样。下一步优先利用已有早期候选trace中的LATE→IMMEDIATE→LATE转换"
    "（52周期正常、3积压、1正常、11积压、55正常）定位重新积压的首个严格关联帧："
    "核对前一树激活/首次DRAW/提交ACK和主线程Render、实际GC、任务/消息阶段及deadline先后，"
    "区分触发积压的耗时与积压后的持续等待；不要把source_id=0的简化事件直接当完整来源ID。"
    "先用现有原始数据完成严格身份/时钟关联，只有缺边界时才补一次有明确范围的采集。"
    "根据实测结果减少持续重复提交或输入到提交段的工作，不采用周期性停顿、全局RAF包装器或恢复desynchronized。"
    "保持preserveDrawingBuffer=true/desynchronized=false、主屏障、RAF-only、0/4ms两次准备、固定Tick及全负载/校验；"
    "当前生产本次对照P95=93.1821ms仅mixed/DPI1的120输入上界，完整帧、多档位/DPI/Player/长时及历史失败、"
    "131Rust忽略、听音与管理员堆暂缓仍未获资格。")
report = dict(identity="n08-lifecycle-transition-progress/1",
    createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status="REJECTED_ONE_BOUNDARY_RECOVERY_NOT_DURABLE", productionChanged=False, productionAdopted=False,
    qualification="NOT_RUN", previousVerification=str(previous), previousVerifiedBindings=prior["bindings"],
    productionSources=old["productionSources"], prepared=old["prepared"], candidateContract=str(contract_path),
    unit=str(contract["candidateCheck"]), types=str(types_path), ui={k:v for k,v in ui.items() if k!="report"},
    inputWindows=inputs, window=window, earlierVersions=earlier, lifecycleFailures=failures,
    validation=dict(unitCases=14, uiScenarios=7, inputWindows=3, inputs=360, currentRetired=71,
                    ordinaryCallbacks=4200, measuredCallbacks=3600, nativeCommits=5338,
                    gpuFrames=32, gpuQueries=128, joinedFrames=31, unassociatedGpuFrames=1,
                    missingFeedback=3, schedulerCycles=122, undrawnActiveTree=121),
    findings=summary, next=nextwork,
    limitations=["Candidate input samples passed, but durable compositor recovery did not; no production promotion.",
                 "Synthetic DOM/CDP lifecycle tests are not physical input, OS visibility or scanout qualification.",
                 "Failed UI attempts exited normally but did not retain an all-observed-owner retirement receipt.",
                 "Earlier version 15ms browser feedback and 80–85ms inputs are not current production latency."],
    failedTraceGate=old["failedTraceGate"], previousFailedWindow=old["previousFailedWindow"],
    previousForeignFailures=old["previousForeignFailures"], failedClockAnalysis=old["failedClockAnalysis"],
    priorOrdinary=old["priorOrdinary"], hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="lifecycle-transition-progress-", dir=base))/"result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=report["status"])))
