"""Bind actual deadline-state evidence, preserving the signed-ID analyzer failure."""
from pathlib import Path
import shutil

exec(compile(Path("scripts/engine-product/record-screenshot-observer-control.py").read_text(
    encoding="utf-8").split("previous=base/")[0], "record-screenshot-observer-control.py", "exec"))
previous = base/"viz-frame-final-verification.json"
prior = read(bind(previous))
old = read(bind(prior["progress"], prior["hashes"][prior["progress"]]))
for p, h in old["productionSources"].items():
    bind(p, h)
contract_path = root/"docs/development/contracts/N08-SCHEDULER-STATE-WINDOW.json"
contract = bound(contract_path)
method = read(bind(contract["methodRecord"]))
for row in method["upstream"]:
    bind(row["path"], row["sha256"])
for row in method["derivation"]:
    bind(row["source"], row["sha256"])
    bind(row["derived"], row["derivedSha256"])
prepared = bound(old["prepared"])
folder = Path(old["prepared"]).parent/"capture-0D2L1w"
gp = root/"artifacts/engine-functional/N08/scheduler-state-window/run-Z9Sco2/result.json"
gate(gp)
raw = bound(folder/"result.json")
gpu = bound(folder/"main-frame-gpu-analysis.json")
browser = bound(folder/"complete-frame-analysis.json")
flow = bound(folder/"viz-frame-flow.json")
analysis = bound(folder/"scheduler-state-analysis.json")
seal = bound(folder/"complete-frame-seal.json")
fix = read(bind(folder/"signed-frame-id-analysis-fix.json"))
for field in ["source", "derived", "failure", "trace"]:
    bind(fix[field], fix[field+"Sha256"])
assert fix["status"] == "ORIGINAL_ANALYZER_REJECTED_VALID_SIGNED_IDS"
assert "IDs must retain integer precision" in Path(fix["failure"]).read_text()
adapter = bound(folder/"viz-frame-cohort-adapter.json")
for change in adapter["changes"]:
    bind(change["source"], change["sourceSha256"])
    bind(change["derived"], change["derivedSha256"])
assert raw["status"] == "PASS" and raw["exit"] == dict(code=0, signal=None)
assert not raw.get("forcedCleanup") and raw["retirement"] == dict(checked=13, alive=[])
assert raw["measurement"]["drawCallbacks"] == 4200 and raw["measurement"]["drawWindow"]["samples"] == 3600
assert raw["measurement"]["commits"] == 5214 and raw["measurement"]["reusedPixels"] == 355
assert len(raw["negativeControls"]) == 12 and gpu["frames"] == 32 and gpu["intervals"] == 128
assert len(gpu["negativeControls"]) == len(browser["negativeControls"]) == 8
assert browser["joinedFrames"] == 31 and len(browser["unassociatedGpuFrames"]) == 1
assert browser["missingFeedbackControl"] and len(flow["negativeControls"]) == 7
assert analysis["joinedFrames"] == 31 and analysis["snapshots"] == 1464
assert analysis["branches"] == {"ACTIVE_TREE_FIRST_DRAW": 31}
assert analysis["mainThreadFast"] == 31 and analysis["branchOrderControls"] == 3
assert len(analysis["negativeControls"]) == 8
assert analysis["priorities"] == {"TREE_PRIORITY_SAME_PRIORITY_FOR_BOTH_TREES": 31}
assert analysis["pendingMainStates"] == {"BEGIN_MAIN_FRAME_SENT": 31}
assert raw["pause"]["afterHold"] == dict(tick=5214, status="paused")
assert raw["audioClosed"]["liveCursors"] == 0 and raw["audioClosed"]["starts"] == raw["audioClosed"]["stops"]
assert raw["rendererHardware"]["attributes"]["preserveDrawingBuffer"]
assert not raw["rendererHardware"]["attributes"]["desynchronized"]
assert seal["status"] == "SEALED" and not seal["dataLossOccurred"] and seal["bytes"] == 16319285
for p in folder.iterdir():
    if p.is_file():
        bind(p)
for p in (root/"scripts/engine-product").glob("*scheduler-state*"):
    if p.is_file():
        bind(p)
for name in ["scheduler-state-capture.log", "scheduler-state-frame-analysis.log", "scheduler-state-flow.log",
             "scheduler-state-analysis.log", "scheduler-state-lint.log"]:
    bind(base/name)
assert not (base/"scheduler-state-lint.log").read_text(encoding="utf-8-sig").strip()
for p in [old["failedTraceGate"], old["previousFailedWindow"]["gate"]]+[f["gate"] for f in old["previousForeignFailures"]]:
    assert read(bind(p))["status"] == "FAIL"
planpath = root/"docs/development/ENGINE-PLAN.json"
plan = read(planpath)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
archive = Path(tempfile.mkdtemp(prefix="scheduler-state-plan-before-", dir=base))
for prefix in ["docs/development", "public/engine-product/docs/development"]:
    for name in ["ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md", "ENGINE-BASELINE.md",
                 "ENGINE-BASELINE.json", "ENGINE-PLAN.json", "RESET-RECORD.md"]:
        p = root/prefix/name
        snapshot = archive/prefix/name
        snapshot.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(p, snapshot)
        bind(snapshot)
summary = (
    "复用当前普通mixed构建，仅增加disabled-by-default-cc.debug.scheduler，完整4200回调/3600测量/5214提交及"
    "暂停/音频/13进程正常退出通过；355次复用像素明确保留，不能将4200回调冒充4200独立完整游戏帧。"
    "32 GPU帧/128区间全部回收，31非边界帧关联到1464调度状态快照。"
    "31帧均在同一BeginImplFrame内、deadline前的终止NONE状态发现active_tree_needs_first_draw=true，"
    "pending_submit_frames=0、无animation worklet、可见且未暂停；主线程快估计=true、树优先级相同且新BeginMainFrame已发出。"
    "按固定版本Chromium分支顺序，IMMEDIATE由上一已激活树首次绘制要求触发，不是ACK节流、滚动优先或主线程慢估计。"
    "同一current_frame_number/commit_count的随后DRAW_IF_POSSIBLE及NONE快照验证此标记被清除并实际提交；"
    "这证明当前积压维持机制，尚未证明最初触发点或应用层能安全恢复低延迟。"
    "trace16,319,285字节、显式时钟偏移差0us、原32MiB/2us上限保留。"
    "新8状态身份负控+3分支顺序控制及原8GPU/8浏览器/缺反馈/7帧流负控通过。"
    "首次帧流分析因浏览器返回负的int64 ID，被旧分析器误设的>2^53正数检查拒绝；保留失败并派生接受精确有符号64位整数的分析器，"
    "不转float，不改时间容差或关联方法。生产和防闪烁路径未改，无普通输入改善或资格完成声明。")
nextwork = (
    "已明确31/31 IMMEDIATE由上一active tree尚未首次绘出触发，主线程快估计/普通优先级，不能继续只复测这一状态。"
    "下一步验证该流水线能否在保留同步合成条件下恢复：设计有界、一次性的呈现队列排空对照，保持原生固定Tick与全负载运行，"
    "保留每个被合并/延后的画面及对输入/更新间隔的代价；此操作只能先作因果诊断，不能将主动跳帧当作生产性能改善。"
    "或者用启动阶段同一帧身份定位进入积压的首个触发点；若浏览器固定机制不可从应用安全改变，应转向已测出的输入到提交段减少排队，"
    "不要关闭合成器保护、desync或把任务移到RAF外。采用任何优化前须普通配对输入与完整帧证据，保持不闪烁。"
    "生产维持主屏障、RAF-only、preserveDrawingBuffer=true/desynchronized=false、0/4ms两次准备、固定Tick和全校验。"
    "N08-02验收仍NOT_RUN，3600完整帧、多档位/DPI/Player/长时资格、历史失败/131Rust忽略及设备/听音暂缓均保留。")
report = dict(
    identity="n08-scheduler-state-progress/1", createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
    status=analysis["status"], productionChanged=False, qualification="NOT_RUN",
    previousVerification=str(previous), previousVerifiedBindings=prior["bindings"],
    productionSources=old["productionSources"], contract=str(contract_path),
    prepared=old["prepared"], gate=str(gp), raw=str(folder/"result.json"),
    analysis=str(folder/"scheduler-state-analysis.json"), signedIdFix=str(folder/"signed-frame-id-analysis-fix.json"),
    validation=dict(callbacks=4200, measured=3600, commits=5214, reusedPixels=355,
                    gpuFrames=32, queries=128, joined=31, snapshots=1464, retired=13,
                    originalControls=12, gpuControls=8, browserControls=8, flowControls=7,
                    stateControls=8, branchOrderControls=3, missingFeedbackControl=True),
    branches=analysis["branches"], mainThreadFast=31, traceBytes=seal["bytes"],
    measurement=raw["measurement"], clock=browser["clock"], parts=flow["parts"],
    failedTraceGate=old["failedTraceGate"], previousFailedWindow=old["previousFailedWindow"],
    previousForeignFailures=old["previousForeignFailures"], failedClockAnalysis=old["failedClockAnalysis"],
    priorOrdinary=old["priorOrdinary"], findings=summary, next=nextwork,
    limitations=analysis["limitations"], hashes=hashes)
out = Path(tempfile.mkdtemp(prefix="scheduler-state-progress-", dir=base))/"result.json"
out.write_text(json.dumps(report, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
task["evidence"].append(out.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = nextwork
planpath.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(path=str(out), bindings=len(hashes), status=report["status"])))
