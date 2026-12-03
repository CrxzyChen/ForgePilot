"""Bind two distinct host diagnostics without promoting them to input qualification."""
from pathlib import Path
import datetime
import hashlib
import json
import os
import shutil
import tempfile

root = Path.cwd()
base = root / "artifacts/engine-product/N08"
read = lambda p: json.loads(Path(p).read_text(encoding="utf-8-sig"))
hashes, memo = {}, {}


def sha(p):
    p = Path(os.path.abspath(p))
    stat = p.stat()
    key = (str(p), stat.st_size, stat.st_mtime_ns)
    if key not in memo:
        with p.open("rb") as f:
            memo[key] = hashlib.file_digest(f, "sha256").hexdigest()
        after = p.stat()
        assert (stat.st_size, stat.st_mtime_ns) == (after.st_size, after.st_mtime_ns)
    return memo[key]


def bind(p, expected=None):
    p = Path(os.path.abspath(p))
    digest = sha(p)
    if expected is not None:
        assert digest == expected, str(p)
    hashes[str(p)] = digest
    return p


def bound(p):
    value = read(bind(p))
    for key in ("hashes", "sourceHashes", "artifactHashes", "projectHashes"):
        for name, digest in value.get(key, {}).items():
            bind(name, digest)
    return value


def gate(name, run, count):
    path = root / "artifacts/engine-functional/N08" / name / run / "result.json"
    result = bound(path)
    assert result["identity"] == "engine-product-development/1"
    assert result["status"] == "PASS" and len(result["cases"]) == count
    assert all(c["status"] == "PASS" for c in result["cases"])
    assert not result["failures"] and not result["skips"] and not result["changedInputs"]
    return dict(path=str(path), cases=result["cases"])


previous_path = bind(base / "binding-content-final-verification.json")
previous = read(previous_path)
bind(previous["progress"], previous["hashes"][previous["progress"]])
for name in ("N08-HOST-WAIT-PHASES.json", "N08-HOST-RECEIPT-PHASES.json"):
    bound(root / "docs/development/contracts" / name)
observer = gate("host-wait-observer", "run-uRCsMk", 3)
captures = []
for name, folder, run, analysis_name, expected_commits, controls in [
    ("host-wait-phases", "studio-engine-profile-prepared-Wcs3mq/capture-PprTaK", "run-3LKEYh", "host-wait-analysis.json", 5389, 7),
    ("host-receipt-phases", "studio-engine-profile-prepared-rlJJxq/capture-bP6SGb", "run-KPs82v", "host-receipt-analysis.json", 5633, 8),
]:
    check = gate(name, run, 1)
    directory = base / folder
    prepared = bound(directory.parent / "prepared.json")
    raw = bound(directory / "result.json")
    analysis = bound(directory / analysis_name)
    host = bound(directory / "host-wait-phases.json")
    assert raw["status"] == "PASS" and raw["progress"]["frames"] == 4200
    assert raw["measurement"]["commits"] == expected_commits and len(raw["negativeControls"]) == 12
    assert raw["retirement"] == dict(checked=13, alive=[]) and raw["exit"] == dict(code=0, signal=None)
    assert raw["sourcePreserved"] and raw["startup"]["pid"] == host["pid"] == analysis["pid"]
    assert analysis["joinedPermits"] == expected_commits-1 and analysis["warmPermits"] == 3600
    assert len(analysis["negativeControls"]) == controls
    assert host["overflow"] == host["gcOverflow"] == host["activeOwner"] == 0 and not host["failures"]
    assert prepared["profile"]["objects"] == 1198
    # Both observer builds contain the exact unchanged canvas/presenter sources.
    for p in ("studio/electron/renderer/EngineViewport.tsx", "studio/electron/renderer/webgl3d-renderer.ts"):
        assert str(root / p) in prepared["sourceHashes"]
        bind(root / p, prepared["sourceHashes"][str(root / p)])
    for file in analysis["hashes"]:
        if Path(file).name == "analyze.py" and Path(file).parent.name.startswith("host-receipt-analysis-"):
            bound(Path(file).parent / "method.json")
    captures.append(dict(name=name, gate=check, raw=str(directory/"result.json"),
                         analysis=str(directory/analysis_name), commits=expected_commits,
                         joinedPermits=analysis["joinedPermits"], gcEvents=analysis["gcEvents"],
                         summary=analysis["summary"], negativeControls=analysis["negativeControls"],
                         retirement=raw["retirement"]))
for name in ("host-wait", "host-receipt"):
    integration = bound(base / f"{name}-build-integration.json")
    assert integration["status"] == "PASS"
    bind(integration["method"], integration["methodSha256"])
    for item in integration["files"]:
        bind(item["path"], item["sha256"])
    for suffix in ("build", "capture", "analysis", "lint"):
        bind(base / f"{name}-{suffix}.log")
    assert not (base / f"{name}-lint.log").read_text(encoding="utf-8-sig").strip()
bind(base / "host-wait-observer.log")
prior_failure = base / "input-capture-page-prepared-MoIErq/capture-1tm9FZ"
failed = bound(prior_failure / "result.json")
ledger = bound(prior_failure / "ledger.json")["report"]
assert failed["warmupRuntime"] == dict(tick=202, status="paused") and ledger["afterTick"] == 202
values = sorted(r["simulationMs"] for r in ledger["commits"])
failed_cost = dict(p95=values[192-1], maximum=max(values))
# ceil(202*.95) is 192; the old pause gap is deliberately excluded from continuous attribution.
assert failed_cost == dict(p95=4.6039, maximum=5.5585)
row196 = ledger["commits"][195]
assert row196["tick"] == 196 and row196["simulationMs"] == 3.6808
bind(__file__)
summary = (
    "沿上轮过载失败先读原生已提交账本：202Tick模拟P954.6039ms/max5.5585ms；"
    "tick196提交间隔51.3877ms而该Tick模拟3.6808ms。确认124.713033ms为相对固定时间线"
    "累计欠账，不能当一次原生调用/GC时长。冻结两轮隔离普通入口诊断，不改生产：主进程有界预分配"
    "阶段数组+Node GC PerformanceObserver，无强制GC/CPU或renderer/GPU追踪，所有文件核验及构建在"
    "窗口外；will-quit统一封存。原3采集器案例通过，普通两轮分别4200回调/5389与5633原生提交，"
    "各12原负控和13进程正常回收，原负载1198/所有准入/固定Tick不变，未再现过载。"
    "第一轮5388permit/热身后3600精确join：宿主链mean11.127ms，RPC10.699/nativeTick3.360/"
    "差额7.339ms，完成确认mean0.246ms；同主进程GC窗口占比0.633%。"
    "第二轮加入Worker请求ID与回执处理8阶段，5632permit/热身后3600join：宿主链mean11.421ms；"
    "reply handler前等待8.948ms，占阶段总和78.35%；DTO解码0.005875、UI0.011811、"
    "audio0.004505、render apply0.817026、Promise恢复0.005423ms。RPC10.969/nativeTick3.541/"
    "差额7.428ms，GC窗口0.607%。两分析7/8负控包含PID/phase/顺序/Tick/容量/负GC时长/"
    "请求ID及GC区间union；无溢出/丢段。DTO解码不包含进入消息回调前V8反序列化；该8.948ms"
    "包含Worker执行与原生响应及跨线程投递，尚不能拆成纯等待/GC/驱动。未把不同窗口逐帧配对，"
    "未推出上轮过载因果。实际暂停截图检查完整Studio/中立场景；单截图不证明时序无闪烁。"
    "防闪烁配置/生产源码/债务保护不变，无新候选或输入资格，N08验收仍NOT_RUN。"
)
next_work = (
    "继续拆已实测主段：第二轮宿主reply handler前mean8.948ms、RPC减NativeTick7.428ms；"
    "主线程DTO/UI/audio各<0.012ms且render apply约0.817ms，先不要优化这些小段。"
    "冻结Worker侧有界分段，按advanceSummary请求ID/Tick与主进程精确join，测runtime-session-worker"
    "收请求→session.advanceForHost→presentation→postReply(layout/fields)→postMessage，"
    "再按需细分native-runtime-client写入/完整响应/JSON解析/项目准入；Node Worker GC单独测，"
    "只比较已验证时钟或相同请求的时长，不能默认跨进程/线程原点相同。保留V8回调前反序列化、"
    "Worker消息排队/唤醒未归因边界；现有主进程GC0.607%不能排除renderer/WorkerGC。"
    "可复用实际当前native compound trace能力但须限定窗口/观察成本，不回到旧失败候选或"
    "旧多窗口数据伪配对。不把局部性能/两个稳定诊断窗口视为普通输入、多DPI/Player/长时资格。"
    "所有构建/文件核验/lint放计时外，保持preserved/desyncfalse/RAF/主fence/0和4ms最多2任务、"
    "完整负载/准入/固定Tick及100ms欠账保护；听音、管理员堆、131忽略仍保留。"
)
out = Path(tempfile.mkdtemp(prefix="host-wait-progress-", dir=base))
result = out / "result.json"
record = dict(identity="n08-host-wait-progress/1", status="HOST_REPLY_PRE_HANDLER_WAIT_ISOLATED",
              createdAt=datetime.datetime.now(datetime.timezone.utc).isoformat(),
              previous=str(previous_path), previousProgress=previous["progress"],
              productionChanged=False, productionAdopted=False, qualification="NOT_RUN",
              summary=summary, next=next_work, observer=observer, captures=captures,
              priorFailedNativeCost=failed_cost,
              visual="Viewed second ordinary paused Workbench PNG: complete chrome and neutral geometry. Not a temporal flicker qualification.",
              limitations=["Two independent diagnostic windows, no paired performance candidate.",
                           "Main GC temporal intersections are not exact causal attribution and say nothing about Worker/renderer GC.",
                           "DTO decode excludes browser/V8 pre-handler structured deserialization.",
                           "Original over-budget, ignored and externally deferred checks remain incomplete."],
              hashes=hashes)
result.write_text(json.dumps(record, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
plan_path = root / "docs/development/ENGINE-PLAN.json"
plan = read(plan_path)
task = next(t for m in plan["milestones"] for t in m["tasks"] if t["id"] == "N08-02")
assert task["status"] == "IMPLEMENTING" and all(a["status"] == "NOT_RUN" for a in task["acceptance"])
snapshots = []
for parent in ("docs/development", "public/docs/development"):
    for name in ("ENGINE-PLAN.json", "ENGINE-DEVELOPMENT.md", "ENGINE-CHECKLIST.md",
                 "ENGINE-BASELINE.md", "ENGINE-BASELINE.json", "RESET-RECORD.md"):
        path = root / parent / name
        if path.exists():
            destination = out / "before" / parent / name
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(path, destination)
            snapshots.append(dict(original=str(path), snapshot=str(destination), sha256=sha(destination)))
(out / "plan-snapshots.json").write_text(json.dumps(snapshots, indent=2), encoding="utf-8")
task["evidence"].append(result.relative_to(root).as_posix())
task["implementation"]["completed"].append(summary)
task["implementation"]["remaining"][0] = next_work
plan_path.write_text(json.dumps(plan, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
print(json.dumps(dict(result=str(result), bindings=len(hashes), status=record["status"],
                      productionChanged=False, qualification="NOT_RUN")))
